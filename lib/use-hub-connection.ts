"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { generateThumbnail, fileSignature } from "@/lib/image";
import { detectFileKind } from "@/lib/file-kind";
import { Sha256Stream } from "@/lib/sha256-stream";
import {
  DEFAULT_CHUNK_BYTES,
  MAX_TRANSFER_BYTES,
  SpeedTracker,
  decodeChunkFrame,
  encodeChunkFrame,
  estimateEtaSeconds,
  type ChunkHeader,
} from "@/lib/transfer-protocol";

/** Files send concurrently, but capped so one huge batch doesn't flood the socket. */
const MAX_CONCURRENT_TRANSFERS = 3;

/** How many receiver bytes must accumulate before we send another ack -- keeps the
 * control channel quiet on big files while still giving the sender a resume point. */
const ACK_INTERVAL_BYTES = 2 * 1024 * 1024;

export { MAX_TRANSFER_BYTES };

export type HubDevice = { id: string; label: string; role: "host" | "guest"; connected: boolean };

export type TransferStatus = "uploading" | "sending" | "receiving" | "paused" | "complete" | "failed";

export type TransferRecord = {
  id: string;
  kind: string;
  fileName: string | null;
  mimeType: string | null;
  byteSize: number | null;
  thumbnailDataUrl: string | null;
  fullDataUrl: string | null;
  status: TransferStatus;
  progress: number;
  bytesTransferred: number;
  speedBps: number;
  etaSeconds: number | null;
  direction: "outgoing" | "incoming";
  fromDeviceId: string | null;
  error: string | null;
  duplicate: boolean;
  historical: boolean;
  createdAt: number;
  checksum: string | null;
  verified: boolean;
};

const EMPTY_INCOMING = (id: string, fromDeviceId: string | null): TransferRecord => ({
  id,
  kind: "file",
  fileName: null,
  mimeType: null,
  byteSize: null,
  thumbnailDataUrl: null,
  fullDataUrl: null,
  status: "receiving",
  progress: 0,
  bytesTransferred: 0,
  speedBps: 0,
  etaSeconds: null,
  direction: "incoming",
  fromDeviceId,
  error: null,
  duplicate: false,
  historical: false,
  createdAt: Date.now(),
  checksum: null,
  verified: false,
});

export type ConnectionStatus = "idle" | "connecting" | "connected" | "reconnecting" | "expired" | "error";

const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 10000];
const BUFFERED_AMOUNT_LIMIT = 2 * 1024 * 1024; // Backpressure guard for chunk sends.

type ReceiveState = {
  nextOffset: number;
  parts: Uint8Array[];
  hasher: Sha256Stream;
  speedTracker: SpeedTracker;
  lastAckSent: number;
  finalChecksum: string | null;
  completeMeta: { checksum: string | null; byteSize: number } | null;
};

function sortedTransfers(map: Map<string, TransferRecord>): TransferRecord[] {
  return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
}

function sleep(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function waitForDrain(socket: WebSocket) {
  while (socket.bufferedAmount > BUFFERED_AMOUNT_LIMIT) {
    await sleep(30);
  }
}

export function useHubConnection() {
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [hub, setHub] = useState<{ code: string; expiresAt: string } | null>(null);
  const [devices, setDevices] = useState<HubDevice[]>([]);
  const [transferMap, setTransferMap] = useState<Map<string, TransferRecord>>(new Map());
  const [error, setError] = useState<string | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
  const connectedRef = useRef(false);
  const reconnectEpochRef = useRef(0);
  const deviceIdRef = useRef<string>("");
  if (!deviceIdRef.current && typeof window !== "undefined") {
    deviceIdRef.current = window.crypto.randomUUID();
  }

  const hubCodeRef = useRef<string | null>(null);
  const roleRef = useRef<"host" | "guest">("guest");
  const labelRef = useRef<string>("This device");
  const manualCloseRef = useRef(false);
  const reconnectAttemptRef = useRef(0);
  const reconnectTimerRef = useRef<number | null>(null);

  const fileCacheRef = useRef<Map<string, File>>(new Map());
  const receiveStateRef = useRef<Map<string, ReceiveState>>(new Map());
  const ackedBytesRef = useRef<Map<string, number>>(new Map());
  const sentSignaturesRef = useRef<Set<string>>(new Set());
  const cancelledRef = useRef<Set<string>>(new Set());
  const pausedRef = useRef<Set<string>>(new Set());
  const objectUrlsRef = useRef<Map<string, string>>(new Map());

  const updateTransfer = useCallback((id: string, patch: Partial<TransferRecord> | ((current: TransferRecord) => Partial<TransferRecord>)) => {
    setTransferMap(current => {
      const existing = current.get(id);
      if (!existing) return current;
      const nextPatch = typeof patch === "function" ? patch(existing) : patch;
      const next = new Map(current);
      next.set(id, { ...existing, ...nextPatch });
      return next;
    });
  }, []);

  const upsertTransfer = useCallback((record: TransferRecord) => {
    setTransferMap(current => {
      const next = new Map(current);
      next.set(record.id, { ...(current.get(record.id) ?? {}), ...record });
      return next;
    });
  }, []);

  const revokeObjectUrl = useCallback((id: string) => {
    const url = objectUrlsRef.current.get(id);
    if (url) {
      URL.revokeObjectURL(url);
      objectUrlsRef.current.delete(id);
    }
  }, []);

  const removeTransfer = useCallback(
    (id: string) => {
      setTransferMap(current => {
        if (!current.has(id)) return current;
        const next = new Map(current);
        next.delete(id);
        return next;
      });
      fileCacheRef.current.delete(id);
      receiveStateRef.current.delete(id);
      ackedBytesRef.current.delete(id);
      revokeObjectUrl(id);
    },
    [revokeObjectUrl],
  );

  /**
   * Guarantees a transfer record exists before applying chunk/complete
   * updates. "transfer-start" persists to Postgres before it is broadcast,
   * while chunk relays are pure in-memory passthroughs with no DB latency --
   * so a receiver can observe chunks (or even completion) before the
   * "transfer-added" message that creates the record arrives. Without this,
   * updateTransfer silently no-ops against a missing entry and the UI gets
   * stuck at 0%/"receiving" forever.
   */
  const ensureIncomingRecord = useCallback((id: string, fromDeviceId: string | null) => {
    setTransferMap(current => {
      if (current.has(id)) return current;
      const next = new Map(current);
      next.set(id, EMPTY_INCOMING(id, fromDeviceId));
      return next;
    });
  }, []);

  /** Finalizes an incoming transfer once both the last byte range and the
   * sender's declared checksum/size are in hand (whichever arrives last
   * triggers this, mirroring ensureIncomingRecord's ordering safety). */
  const tryFinalizeIncoming = useCallback(
    (transferId: string) => {
      const state = receiveStateRef.current.get(transferId);
      if (!state || state.finalChecksum == null || !state.completeMeta) return;
      const { checksum: declaredChecksum, byteSize: declaredByteSize } = state.completeMeta;
      const totalBytes = state.parts.reduce((sum, part) => sum + part.byteLength, 0);
      updateTransfer(transferId, current => {
        const sizeMatches = declaredByteSize == null || totalBytes === declaredByteSize;
        const checksumMatches = !declaredChecksum || declaredChecksum === state.finalChecksum;
        if (!sizeMatches || !checksumMatches) {
          return { status: "failed", progress: 100, error: "The received file failed integrity verification. Ask the sender to try again." };
        }
        const blob = new Blob(state.parts as BlobPart[], { type: current.mimeType || "application/octet-stream" });
        const objectUrl = URL.createObjectURL(blob);
        objectUrlsRef.current.set(transferId, objectUrl);
        return {
          status: "complete",
          progress: 100,
          bytesTransferred: totalBytes,
          speedBps: 0,
          etaSeconds: null,
          fullDataUrl: objectUrl,
          checksum: state.finalChecksum,
          verified: true,
        };
      });
      receiveStateRef.current.delete(transferId);
    },
    [updateTransfer],
  );

  const handleIncomingChunk = useCallback(
    (header: ChunkHeader, payload: Uint8Array) => {
      const { transferId, offset, length, isLast } = header;
      ensureIncomingRecord(transferId, null);

      let state = receiveStateRef.current.get(transferId);
      if (!state) {
        state = {
          nextOffset: 0,
          parts: [],
          hasher: new Sha256Stream(),
          speedTracker: new SpeedTracker(0),
          lastAckSent: 0,
          finalChecksum: null,
          completeMeta: null,
        };
        receiveStateRef.current.set(transferId, state);
      }

      // Duplicate byte range (e.g. re-sent after a reconnect): already applied, ignore.
      if (offset < state.nextOffset) return;
      // Out-of-order/gap: bytes were lost (e.g. this receiver was briefly
      // disconnected while the sender kept going). The sender's ack-based
      // resume keeps this rare, but silently dropping it would otherwise
      // freeze the transfer forever while leaking the buffered parts and
      // hasher state. Fail cleanly and release that state instead.
      if (offset > state.nextOffset) {
        receiveStateRef.current.delete(transferId);
        updateTransfer(transferId, { status: "failed", error: "Connection was interrupted during the transfer. Ask the sender to retry." });
        return;
      }

      state.parts.push(payload);
      state.hasher.update(payload);
      state.nextOffset += length;

      const socket = socketRef.current;
      if (socket && socket.readyState === WebSocket.OPEN && (state.nextOffset - state.lastAckSent >= ACK_INTERVAL_BYTES || isLast)) {
        socket.send(JSON.stringify({ type: "transfer-ack", transferId, receivedBytes: state.nextOffset }));
        state.lastAckSent = state.nextOffset;
      }

      updateTransfer(transferId, current => {
        const byteSize = current.byteSize ?? null;
        const progress = byteSize && byteSize > 0 ? Math.min(100, Math.round((state!.nextOffset / byteSize) * 100)) : isLast ? 100 : current.progress;
        const { speedBps } = state!.speedTracker.sample(state!.nextOffset);
        const etaSeconds = byteSize ? estimateEtaSeconds(byteSize - state!.nextOffset, speedBps) : null;
        return { status: "receiving", progress, bytesTransferred: state!.nextOffset, speedBps, etaSeconds };
      });

      if (isLast) {
        state.finalChecksum = state.hasher.digestHex();
        tryFinalizeIncoming(transferId);
      }
    },
    [ensureIncomingRecord, tryFinalizeIncoming, updateTransfer],
  );

  const clearReconnectTimer = useCallback(() => {
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const openSocket = useCallback(() => {
    if (typeof window === "undefined" || !hubCodeRef.current) return;
    socketRef.current?.close();

    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
    socket.binaryType = "arraybuffer";
    socketRef.current = socket;

    socket.addEventListener("open", () => {
      // Guards against a superseded socket (e.g. one openSocket() call racing
      // another) firing "open" after a newer socket has already taken over --
      // otherwise a stale "hello" could re-register a dead connection.
      if (socketRef.current !== socket) return;
      socket.send(
        JSON.stringify({
          type: "hello",
          hubCode: hubCodeRef.current,
          deviceId: deviceIdRef.current,
          deviceLabel: labelRef.current,
          role: roleRef.current,
        }),
      );
    });

    socket.addEventListener("message", event => {
      // Ignore events from a socket that openSocket() has already superseded
      // (its "close"/"message" handlers can still fire asynchronously after
      // socketRef.current has moved on) -- otherwise a stale event can
      // duplicate reconnect scheduling or apply updates from a dead connection.
      if (socketRef.current !== socket) return;
      if (event.data instanceof ArrayBuffer) {
        const { header, payload } = decodeChunkFrame(event.data);
        handleIncomingChunk(header, payload);
        return;
      }

      let message: Record<string, unknown>;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }

      switch (message.type) {
        case "welcome": {
          reconnectAttemptRef.current = 0;
          connectedRef.current = true;
          reconnectEpochRef.current += 1;
          setHub(message.hub as { code: string; expiresAt: string });
          setDevices(message.devices as HubDevice[]);
          const history = (message.transfers as Array<Record<string, unknown>>) ?? [];
          // Merge DB history into (never replace) the live transfer map. On a
          // fresh connect the map is empty, so this behaves identically to
          // before. On a *reconnect* mid-transfer, replacing the map outright
          // would discard this session's live in-progress records (sender or
          // receiver) -- their ids aren't necessarily "delivered" yet in the
          // DB, and stomping them with a stale/incomplete DB row would freeze
          // or mislabel a transfer that is actually still running.
          setTransferMap(current => {
            const next = new Map(current);
            history.forEach((item, index) => {
              const id = item.id as string;
              if (next.has(id)) return; // Already tracked live this session -- keep it as-is.
              const isOwn = item.fromDeviceId === deviceIdRef.current;
              const byteSize = (item.byteSize as number | null) ?? null;
              // Anything not explicitly "delivered" was abandoned by a session
              // that's no longer around to finish it (this client never saw it
              // live) -- report it as failed rather than falsely "complete".
              const status: TransferStatus = item.status === "delivered" ? "complete" : "failed";
              next.set(id, {
                id,
                kind: (item.kind as string) ?? "file",
                fileName: (item.fileName as string | null) ?? null,
                mimeType: (item.mimeType as string | null) ?? null,
                byteSize,
                thumbnailDataUrl: (item.thumbnailDataUrl as string | null) ?? null,
                fullDataUrl: null,
                status,
                progress: status === "complete" ? 100 : 0,
                bytesTransferred: status === "complete" ? byteSize ?? 0 : 0,
                speedBps: 0,
                etaSeconds: null,
                direction: isOwn ? "outgoing" : "incoming",
                fromDeviceId: (item.fromDeviceId as string | null) ?? null,
                error: status === "failed" ? "Transfer was not completed." : null,
                duplicate: false,
                historical: true,
                createdAt: Date.now() - (history.length - index) * 1000,
                checksum: null,
                verified: false,
              });
            });
            return next;
          });
          setStatus("connected");
          setError(null);
          return;
        }
        case "presence":
          setDevices(message.devices as HubDevice[]);
          return;
        case "transfer-added": {
          const transfer = message.transfer as {
            id: string;
            kind: string;
            fileName: string | null;
            mimeType: string | null;
            byteSize: number | null;
            thumbnailDataUrl: string | null;
          };
          const fromDeviceId = message.fromDeviceId as string;
          const isOwn = fromDeviceId === deviceIdRef.current;
          if (isOwn) {
            // Our own transfer echoed back once persisted; the optimistic record already exists.
            return;
          }
          // Merge metadata into any record that chunks may have already
          // created (see ensureIncomingRecord) instead of overwriting -- otherwise a
          // late-arriving "transfer-added" would reset progress/status back to 0.
          setTransferMap(current => {
            const existing = current.get(transfer.id);
            const next = new Map(current);
            next.set(transfer.id, {
              ...(existing ?? EMPTY_INCOMING(transfer.id, fromDeviceId)),
              kind: transfer.kind,
              fileName: transfer.fileName,
              mimeType: transfer.mimeType,
              byteSize: transfer.byteSize,
              thumbnailDataUrl: existing?.thumbnailDataUrl ?? transfer.thumbnailDataUrl,
              direction: "incoming",
              fromDeviceId,
            });
            return next;
          });
          return;
        }
        case "transfer-thumbnail": {
          const { transferId, thumbnailDataUrl, fromDeviceId } = message as { transferId: string; thumbnailDataUrl: string; fromDeviceId?: string };
          if (fromDeviceId === deviceIdRef.current) return;
          updateTransfer(transferId, { thumbnailDataUrl });
          return;
        }
        case "transfer-ack": {
          const { transferId, receivedBytes } = message as { transferId: string; receivedBytes: number };
          if (fileCacheRef.current.has(transferId)) {
            ackedBytesRef.current.set(transferId, receivedBytes);
          }
          return;
        }
        case "transfer-pause": {
          const { transferId } = message as { transferId: string };
          updateTransfer(transferId, { status: "paused" });
          return;
        }
        case "transfer-resume": {
          const { transferId } = message as { transferId: string };
          updateTransfer(transferId, current => ({ status: current.direction === "outgoing" ? "sending" : "receiving" }));
          return;
        }
        case "transfer-complete": {
          const { transferId, fromDeviceId, checksum, byteSize } = message as {
            transferId: string;
            fromDeviceId?: string;
            checksum?: string | null;
            byteSize?: number | null;
          };
          if (fromDeviceId && fromDeviceId === deviceIdRef.current) {
            // Our own send already finalized locally when the send loop finished.
            return;
          }
          ensureIncomingRecord(transferId, fromDeviceId ?? null);
          let state = receiveStateRef.current.get(transferId);
          if (!state) {
            state = {
              nextOffset: 0,
              parts: [],
              hasher: new Sha256Stream(),
              speedTracker: new SpeedTracker(0),
              lastAckSent: 0,
              finalChecksum: null,
              completeMeta: null,
            };
            receiveStateRef.current.set(transferId, state);
          }
          state.completeMeta = { checksum: checksum ?? null, byteSize: typeof byteSize === "number" ? byteSize : 0 };
          if (state.completeMeta.byteSize === 0 && state.nextOffset === 0) {
            // Empty file: no chunk frame will have byte content beyond the marker one.
            state.finalChecksum = state.finalChecksum ?? state.hasher.digestHex();
          }
          tryFinalizeIncoming(transferId);
          return;
        }
        case "transfer-failed": {
          const { transferId, reason } = message as { transferId: string; reason?: string };
          receiveStateRef.current.delete(transferId);
          updateTransfer(transferId, { status: "failed", error: reason ?? "Transfer failed." });
          return;
        }
        case "transfer-removed": {
          removeTransfer(message.transferId as string);
          return;
        }
        case "hub-expired":
          clearReconnectTimer();
          manualCloseRef.current = true;
          setStatus("expired");
          setError("This hub has expired.");
          objectUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
          objectUrlsRef.current.clear();
          setTransferMap(new Map());
          fileCacheRef.current.clear();
          receiveStateRef.current.clear();
          return;
        case "error":
          setError((message as { message?: string }).message ?? "Something went wrong.");
          return;
        default:
      }
    });

    socket.addEventListener("close", () => {
      if (socketRef.current !== socket) return;
      connectedRef.current = false;
      if (manualCloseRef.current) {
        setStatus("idle");
        return;
      }
      const attempt = reconnectAttemptRef.current;
      if (attempt >= RECONNECT_DELAYS_MS.length) {
        setStatus("error");
        setError("Lost connection to the realtime server.");
        return;
      }
      setStatus("reconnecting");
      const delay = RECONNECT_DELAYS_MS[attempt];
      reconnectAttemptRef.current += 1;
      clearReconnectTimer();
      reconnectTimerRef.current = window.setTimeout(() => openSocket(), delay);
    });

    socket.addEventListener("error", () => {
      if (socketRef.current !== socket) return;
      setError("Couldn't reach the realtime server.");
    });
  }, [clearReconnectTimer, ensureIncomingRecord, handleIncomingChunk, removeTransfer, tryFinalizeIncoming, updateTransfer]);

  const connect = useCallback(
    (hubCode: string, role: "host" | "guest", label: string) => {
      manualCloseRef.current = false;
      reconnectAttemptRef.current = 0;
      clearReconnectTimer();
      hubCodeRef.current = hubCode;
      roleRef.current = role;
      labelRef.current = label;
      setStatus("connecting");
      setError(null);
      openSocket();
    },
    [clearReconnectTimer, openSocket],
  );

  const disconnect = useCallback(() => {
    manualCloseRef.current = true;
    clearReconnectTimer();
    socketRef.current?.close();
    socketRef.current = null;
    connectedRef.current = false;
    hubCodeRef.current = null;
    setStatus("idle");
    setHub(null);
    setDevices([]);
    objectUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    objectUrlsRef.current.clear();
    setTransferMap(new Map());
    fileCacheRef.current.clear();
    receiveStateRef.current.clear();
    ackedBytesRef.current.clear();
    sentSignaturesRef.current.clear();
    cancelledRef.current.clear();
    pausedRef.current.clear();
  }, [clearReconnectTimer]);

  /**
   * Streams a File in fixed-size slices directly as binary WebSocket frames --
   * never reading (or holding) more than one chunk in memory at a time, and
   * never base64-encoding anything. Handles pause/resume, cancellation, and
   * automatically resumes from the last acknowledged byte after a reconnect
   * (the read cursor and running checksum both live in this closure, so a
   * dropped/rebuilt socket doesn't lose transfer progress).
   */
  const transmitChunks = useCallback(
    async (file: File, transferId: string) => {
      const total = file.size;
      const hasher = new Sha256Stream();
      const speedTracker = new SpeedTracker(0);
      let offset = 0;
      let lastEpochSeen = reconnectEpochRef.current;
      let sentAny = false;

      while (offset < total || !sentAny) {
        if (cancelledRef.current.has(transferId)) throw new Error("Cancelled.");

        while (pausedRef.current.has(transferId)) {
          if (cancelledRef.current.has(transferId)) throw new Error("Cancelled.");
          await sleep(150);
        }

        // Wait for a live, fully-handshaked connection (covers both the
        // initial send and resuming after a reconnect mid-transfer).
        while (!connectedRef.current || !socketRef.current || socketRef.current.readyState !== WebSocket.OPEN) {
          if (cancelledRef.current.has(transferId)) throw new Error("Cancelled.");
          await sleep(200);
        }

        if (reconnectEpochRef.current !== lastEpochSeen) {
          // The socket was rebuilt since our last send -- rewind to the last
          // byte the receiver actually acknowledged so no gap is left behind.
          offset = Math.min(offset, ackedBytesRef.current.get(transferId) ?? 0);
          lastEpochSeen = reconnectEpochRef.current;
        }

        const socket = socketRef.current;
        const end = Math.min(offset + DEFAULT_CHUNK_BYTES, total);
        const slice = file.slice(offset, end);
        // eslint-disable-next-line no-await-in-loop
        const buffer = await slice.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const isLast = end >= total;

        // eslint-disable-next-line no-await-in-loop
        await waitForDrain(socket);
        if (socket.readyState !== WebSocket.OPEN) continue; // Dropped mid-wait; loop will re-wait for connectivity, re-reading this same range.

        // Only commit these bytes to the running checksum once the send is
        // actually going out -- hashing before this point would double-count
        // the range if the drain wait above found the socket closed and this
        // iteration had to retry the same offset.
        hasher.update(bytes);
        socket.send(encodeChunkFrame({ type: "chunk", transferId, offset, length: bytes.byteLength, isLast }, bytes));
        offset = end;
        sentAny = true;

        const { speedBps } = speedTracker.sample(offset);
        const etaSeconds = estimateEtaSeconds(total - offset, speedBps);
        const progress = total > 0 ? Math.round((offset / total) * 100) : 100;
        updateTransfer(transferId, { progress, bytesTransferred: offset, speedBps, etaSeconds, status: "sending" });
      }

      const checksum = hasher.digestHex();
      const socket = socketRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "transfer-complete", transferId, checksum, byteSize: total }));
      }
      return checksum;
    },
    [updateTransfer],
  );

  /**
   * Sends any file kind through the exact same pipeline: an instant
   * "Preparing..." card appears synchronously (before any bytes are read),
   * then the file streams to the hub chunk-by-chunk. Only the (optional)
   * thumbnail step is image-specific -- it is skipped entirely for every
   * other file type and never blocks the card or the transfer from starting.
   */
  const sendFile = useCallback(
    async (file: File, options: { force?: boolean } = {}) => {
      if (file.size > MAX_TRANSFER_BYTES) {
        throw new Error(`That file is larger than the ${Math.round(MAX_TRANSFER_BYTES / (1024 * 1024 * 1024))}GB limit.`);
      }
      const socket = socketRef.current;
      // A freshly-opened socket can be readyState OPEN before the "hello" ->
      // "welcome" hub-join handshake finishes server-side (that round trip
      // awaits a couple of DB calls). Sending "transfer-start" in that window
      // would be rejected server-side with no transferId attached, leaving
      // this card stuck forever. Require the handshake to be complete too.
      if (!socket || socket.readyState !== WebSocket.OPEN || !connectedRef.current) {
        throw new Error("Not connected to a hub yet.");
      }
      const signature = fileSignature(file);
      const isDuplicate = sentSignaturesRef.current.has(signature) && !options.force;
      sentSignaturesRef.current.add(signature);

      const transferId = window.crypto.randomUUID();
      const kind = detectFileKind(file.type, file.name);
      fileCacheRef.current.set(transferId, file);
      cancelledRef.current.delete(transferId);
      pausedRef.current.delete(transferId);
      ackedBytesRef.current.set(transferId, 0);

      // Card appears instantly -- everything below this point is metadata we
      // already have synchronously from the File object itself, no I/O yet.
      upsertTransfer({
        id: transferId,
        kind,
        fileName: file.name,
        mimeType: file.type,
        byteSize: file.size,
        thumbnailDataUrl: null,
        fullDataUrl: null,
        status: "uploading",
        progress: 0,
        bytesTransferred: 0,
        speedBps: 0,
        etaSeconds: null,
        direction: "outgoing",
        fromDeviceId: deviceIdRef.current,
        error: null,
        duplicate: isDuplicate,
        historical: false,
        createdAt: Date.now(),
        checksum: null,
        verified: false,
      });

      try {
        if (cancelledRef.current.has(transferId)) throw new Error("Cancelled.");
        socket.send(
          JSON.stringify({
            type: "transfer-start",
            transferId,
            kind,
            fileName: file.name,
            mimeType: file.type,
            byteSize: file.size,
          }),
        );

        // Thumbnails decode straight from the File (no whole-file read) and
        // never block the transfer -- they arrive as a follow-up update.
        if (kind === "image") {
          generateThumbnail(file)
            .then(thumbnail => {
              if (!thumbnail.dataUrl) return;
              updateTransfer(transferId, { thumbnailDataUrl: thumbnail.dataUrl });
              const currentSocket = socketRef.current;
              if (currentSocket && currentSocket.readyState === WebSocket.OPEN) {
                currentSocket.send(JSON.stringify({ type: "transfer-thumbnail", transferId, thumbnailDataUrl: thumbnail.dataUrl }));
              }
            })
            .catch(() => {});
        }

        updateTransfer(transferId, { status: "sending" });
        const checksum = await transmitChunks(file, transferId);

        // The file is already resident locally -- an object URL is a cheap,
        // zero-copy way to preview/download/copy it without re-reading bytes.
        const objectUrl = URL.createObjectURL(file);
        objectUrlsRef.current.set(transferId, objectUrl);
        updateTransfer(transferId, {
          status: "complete",
          progress: 100,
          bytesTransferred: file.size,
          speedBps: 0,
          etaSeconds: null,
          fullDataUrl: objectUrl,
          checksum,
          verified: true,
        });
        // Retry is only ever offered for "failed" transfers, so once a send
        // completes there's no further use for holding onto the File (which,
        // for large files, is otherwise pinned in memory for the rest of the
        // session) or its ack-tracking entry.
        fileCacheRef.current.delete(transferId);
        ackedBytesRef.current.delete(transferId);
        return transferId;
      } catch (err) {
        const cancelled = cancelledRef.current.has(transferId);
        const message = cancelled ? "Cancelled." : err instanceof Error ? err.message : "Couldn't send that file.";
        updateTransfer(transferId, { status: "failed", error: message });
        socket.send(JSON.stringify({ type: "transfer-failed", transferId, reason: message }));
        throw err;
      } finally {
        cancelledRef.current.delete(transferId);
        pausedRef.current.delete(transferId);
      }
    },
    [transmitChunks, updateTransfer, upsertTransfer],
  );

  /** Sends multiple files with bounded concurrency so a large batch doesn't overwhelm the connection. */
  const sendFiles = useCallback(
    async (files: File[]) => {
      let cursor = 0;
      const worker = async () => {
        while (cursor < files.length) {
          const file = files[cursor++];
          try {
            // eslint-disable-next-line no-await-in-loop
            await sendFile(file);
          } catch {
            // Individual failures are already recorded on the transfer itself.
          }
        }
      };
      await Promise.all(Array.from({ length: Math.min(MAX_CONCURRENT_TRANSFERS, files.length) }, worker));
    },
    [sendFile],
  );

  const cancelTransfer = useCallback((transferId: string) => {
    cancelledRef.current.add(transferId);
    pausedRef.current.delete(transferId);
  }, []);

  const pauseTransfer = useCallback(
    (transferId: string) => {
      pausedRef.current.add(transferId);
      updateTransfer(transferId, { status: "paused" });
      const socket = socketRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "transfer-pause", transferId }));
      }
    },
    [updateTransfer],
  );

  const resumeTransfer = useCallback(
    (transferId: string) => {
      pausedRef.current.delete(transferId);
      updateTransfer(transferId, { status: "sending" });
      const socket = socketRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "transfer-resume", transferId }));
      }
    },
    [updateTransfer],
  );

  const retryTransfer = useCallback(
    async (transferId: string) => {
      const file = fileCacheRef.current.get(transferId);
      if (!file) {
        throw new Error("The original file is no longer available. Please send it again.");
      }
      removeTransfer(transferId);
      await sendFile(file, { force: true });
    },
    [removeTransfer, sendFile],
  );

  const deleteTransfer = useCallback(
    (transferId: string) => {
      const socket = socketRef.current;
      if (socket && socket.readyState === WebSocket.OPEN) {
        socket.send(JSON.stringify({ type: "transfer-delete", transferId }));
      }
      removeTransfer(transferId);
    },
    [removeTransfer],
  );

  useEffect(
    () => () => {
      manualCloseRef.current = true;
      clearReconnectTimer();
      socketRef.current?.close();
      objectUrlsRef.current.forEach(url => URL.revokeObjectURL(url));
    },
    [clearReconnectTimer],
  );

  return {
    status,
    hub,
    devices,
    transfers: sortedTransfers(transferMap),
    error,
    deviceId: deviceIdRef.current,
    connect,
    disconnect,
    sendFile,
    sendFiles,
    cancelTransfer,
    pauseTransfer,
    resumeTransfer,
    retryTransfer,
    deleteTransfer,
  };
}
