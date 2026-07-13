"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { MAX_TRANSFER_BYTES, base64ToArrayBuffer, chunkBase64, fileSignature, generateThumbnail, readFileForTransfer, sha256Hex } from "@/lib/image";
import { detectFileKind } from "@/lib/file-kind";

/** Files send concurrently, but capped so one huge batch doesn't flood the socket. */
const MAX_CONCURRENT_TRANSFERS = 3;

export type HubDevice = { id: string; label: string; role: "host" | "guest"; connected: boolean };

export type TransferStatus = "uploading" | "sending" | "receiving" | "complete" | "failed";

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

function sortedTransfers(map: Map<string, TransferRecord>): TransferRecord[] {
  return Array.from(map.values()).sort((a, b) => b.createdAt - a.createdAt);
}

async function waitForDrain(socket: WebSocket) {
  while (socket.bufferedAmount > BUFFERED_AMOUNT_LIMIT) {
    await new Promise(resolve => setTimeout(resolve, 30));
  }
}

export function useHubConnection() {
  const [status, setStatus] = useState<ConnectionStatus>("idle");
  const [hub, setHub] = useState<{ code: string; expiresAt: string } | null>(null);
  const [devices, setDevices] = useState<HubDevice[]>([]);
  const [transferMap, setTransferMap] = useState<Map<string, TransferRecord>>(new Map());
  const [error, setError] = useState<string | null>(null);

  const socketRef = useRef<WebSocket | null>(null);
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
  const chunkBufferRef = useRef<Map<string, string[]>>(new Map());
  const sentSignaturesRef = useRef<Set<string>>(new Set());
  const cancelledRef = useRef<Set<string>>(new Set());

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

  const removeTransfer = useCallback((id: string) => {
    setTransferMap(current => {
      if (!current.has(id)) return current;
      const next = new Map(current);
      next.delete(id);
      return next;
    });
    fileCacheRef.current.delete(id);
    chunkBufferRef.current.delete(id);
  }, []);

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

  /**
   * Verifies the fully-reassembled bytes against the sender's declared size
   * and SHA-256 checksum before marking a received transfer complete. This
   * is the automated sender/receiver validation step -- the file only shows
   * as "complete" once it is confirmed byte-for-byte identical.
   */
  const verifyIncomingTransfer = useCallback(
    (transferId: string, base64: string) => {
      (async () => {
        try {
          const arrayBuffer = base64ToArrayBuffer(base64);
          const checksum = await sha256Hex(arrayBuffer);
          updateTransfer(transferId, current => {
            const sizeMatches = current.byteSize == null || arrayBuffer.byteLength === current.byteSize;
            const checksumMatches = !current.checksum || checksum === current.checksum;
            if (!sizeMatches || !checksumMatches) {
              return { status: "failed", progress: 100, error: "The received file failed integrity verification. Ask the sender to try again." };
            }
            return {
              status: "complete",
              progress: 100,
              fullDataUrl: `data:${current.mimeType ?? "application/octet-stream"};base64,${base64}`,
              verified: true,
            };
          });
        } catch {
          updateTransfer(transferId, { status: "failed", error: "Couldn't verify the received file." });
        }
      })();
    },
    [updateTransfer],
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
    socketRef.current = socket;

    socket.addEventListener("open", () => {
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
      let message: Record<string, unknown>;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }

      switch (message.type) {
        case "welcome": {
          reconnectAttemptRef.current = 0;
          setHub(message.hub as { code: string; expiresAt: string });
          setDevices(message.devices as HubDevice[]);
          const history = (message.transfers as Array<Record<string, unknown>>) ?? [];
          const historyMap = new Map<string, TransferRecord>();
          history.forEach((item, index) => {
            const id = item.id as string;
            const isOwn = item.fromDeviceId === deviceIdRef.current;
            historyMap.set(id, {
              id,
              kind: (item.kind as string) ?? "file",
              fileName: (item.fileName as string | null) ?? null,
              mimeType: (item.mimeType as string | null) ?? null,
              byteSize: (item.byteSize as number | null) ?? null,
              thumbnailDataUrl: (item.thumbnailDataUrl as string | null) ?? null,
              fullDataUrl: null,
              status: item.status === "delivered" ? "complete" : item.status === "failed" ? "failed" : "complete",
              progress: 100,
              direction: isOwn ? "outgoing" : "incoming",
              fromDeviceId: (item.fromDeviceId as string | null) ?? null,
              error: null,
              duplicate: false,
              historical: true,
              createdAt: Date.now() - (history.length - index) * 1000,
              checksum: null,
              verified: false,
            });
          });
          setTransferMap(historyMap);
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
            checksum: string | null;
          };
          const fromDeviceId = message.fromDeviceId as string;
          const isOwn = fromDeviceId === deviceIdRef.current;
          if (isOwn) {
            // Our own transfer echoed back once persisted; the optimistic record already exists.
            return;
          }
          // Merge metadata into any record that chunks/completion may have already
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
              thumbnailDataUrl: transfer.thumbnailDataUrl,
              checksum: transfer.checksum ?? null,
              direction: "incoming",
              fromDeviceId,
            });
            return next;
          });
          return;
        }
        case "transfer-chunk": {
          const { transferId, index, total, data, fromDeviceId } = message as { transferId: string; index: number; total: number; data: string; fromDeviceId: string };
          if (fromDeviceId === deviceIdRef.current) return;
          ensureIncomingRecord(transferId, fromDeviceId);
          const buffer = chunkBufferRef.current.get(transferId) ?? [];
          buffer[index] = data;
          chunkBufferRef.current.set(transferId, buffer);
          const received = buffer.filter(Boolean).length;
          const progress = total > 0 ? Math.round((received / total) * 100) : 0;
          updateTransfer(transferId, { progress, status: "receiving" });
          return;
        }
        case "transfer-complete": {
          const { transferId, fromDeviceId } = message as { transferId: string; fromDeviceId?: string };
          if (fromDeviceId && fromDeviceId === deviceIdRef.current) {
            updateTransfer(transferId, { status: "complete", progress: 100 });
            return;
          }
          ensureIncomingRecord(transferId, fromDeviceId ?? null);
          const buffer = chunkBufferRef.current.get(transferId);
          chunkBufferRef.current.delete(transferId);
          if (!buffer || buffer.filter(Boolean).length === 0) {
            updateTransfer(transferId, { status: "failed", error: "No data was received." });
            return;
          }
          const base64 = buffer.join("");
          verifyIncomingTransfer(transferId, base64);
          return;
        }
        case "transfer-failed": {
          const { transferId, reason } = message as { transferId: string; reason?: string };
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
          setTransferMap(new Map());
          fileCacheRef.current.clear();
          chunkBufferRef.current.clear();
          return;
        case "error":
          setError((message as { message?: string }).message ?? "Something went wrong.");
          return;
        default:
      }
    });

    socket.addEventListener("close", () => {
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
      setError("Couldn't reach the realtime server.");
    });
  }, [clearReconnectTimer, ensureIncomingRecord, removeTransfer, updateTransfer, upsertTransfer, verifyIncomingTransfer]);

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
    hubCodeRef.current = null;
    setStatus("idle");
    setHub(null);
    setDevices([]);
    setTransferMap(new Map());
    fileCacheRef.current.clear();
    chunkBufferRef.current.clear();
    sentSignaturesRef.current.clear();
    cancelledRef.current.clear();
  }, [clearReconnectTimer]);

  /** Streams already-encoded chunks over the wire; used for every file kind identically. */
  const transmitChunks = useCallback(
    async (base64: string, transferId: string) => {
      const socket = socketRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        throw new Error("Not connected to a hub yet.");
      }
      const chunks = chunkBase64(base64);
      const total = chunks.length;

      for (let index = 0; index < chunks.length; index++) {
        if (cancelledRef.current.has(transferId)) throw new Error("Cancelled.");
        if (index > 0) await waitForDrain(socket);
        if (socket.readyState !== WebSocket.OPEN) throw new Error("Connection dropped mid-transfer.");
        socket.send(JSON.stringify({ type: "transfer-chunk", transferId, index, total, data: chunks[index] }));
        updateTransfer(transferId, { progress: Math.round(((index + 1) / total) * 100) });
      }

      socket.send(JSON.stringify({ type: "transfer-complete", transferId }));
      updateTransfer(transferId, { status: "complete", progress: 100 });
    },
    [updateTransfer],
  );

  /**
   * Sends any file kind through the exact same pipeline: read once as raw
   * bytes, checksum, chunk, stream. Only the (optional) thumbnail step is
   * image-specific -- it is skipped entirely for every other file type.
   */
  const sendFile = useCallback(
    async (file: File, options: { force?: boolean } = {}) => {
      if (file.size > MAX_TRANSFER_BYTES) {
        throw new Error(`That file is larger than the ${Math.round(MAX_TRANSFER_BYTES / (1024 * 1024))}MB limit.`);
      }
      const socket = socketRef.current;
      if (!socket || socket.readyState !== WebSocket.OPEN) {
        throw new Error("Not connected to a hub yet.");
      }
      const signature = fileSignature(file);
      const isDuplicate = sentSignaturesRef.current.has(signature) && !options.force;
      sentSignaturesRef.current.add(signature);

      const transferId = window.crypto.randomUUID();
      const kind = detectFileKind(file.type, file.name);
      fileCacheRef.current.set(transferId, file);
      cancelledRef.current.delete(transferId);

      // Read the original bytes exactly once (no canvas/re-encoding) to derive
      // both the transfer payload and its SHA-256 checksum from the same data.
      // Thumbnails are only generated for images -- every other kind previews
      // with a generic type icon in the UI instead.
      const [thumbnail, { base64, checksum, byteLength }] = await Promise.all([
        kind === "image" ? generateThumbnail(file) : Promise.resolve({ dataUrl: "", width: 0, height: 0 }),
        readFileForTransfer(file),
      ]);

      upsertTransfer({
        id: transferId,
        kind,
        fileName: file.name,
        mimeType: file.type,
        byteSize: byteLength,
        thumbnailDataUrl: thumbnail.dataUrl || null,
        fullDataUrl: `data:${file.type || "application/octet-stream"};base64,${base64}`,
        status: "uploading",
        progress: 0,
        direction: "outgoing",
        fromDeviceId: deviceIdRef.current,
        error: null,
        duplicate: isDuplicate,
        historical: false,
        createdAt: Date.now(),
        checksum,
        verified: true,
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
            byteSize: byteLength,
            thumbnailDataUrl: thumbnail.dataUrl || null,
            checksum,
          }),
        );
        updateTransfer(transferId, { status: "sending" });
        await transmitChunks(base64, transferId);
        return transferId;
      } catch (err) {
        const cancelled = cancelledRef.current.has(transferId);
        const message = cancelled ? "Cancelled." : err instanceof Error ? err.message : "Couldn't send that file.";
        updateTransfer(transferId, { status: "failed", error: message });
        socket.send(JSON.stringify({ type: "transfer-failed", transferId, reason: message }));
        throw err;
      } finally {
        cancelledRef.current.delete(transferId);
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
  }, []);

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
    retryTransfer,
    deleteTransfer,
  };
}
