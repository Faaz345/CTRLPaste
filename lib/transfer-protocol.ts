"use client";

// Wire format for file bytes: every chunk is sent as a single WebSocket
// *binary* frame (never JSON/base64) so large files never inflate by ~33%
// or require building one giant string. Each frame is:
//
//   [4 bytes big-endian header length] [UTF-8 JSON header] [raw chunk bytes]
//
// The header carries just enough routing/reassembly metadata (transferId,
// byte offset, length, whether this is the final chunk); the payload is the
// exact original bytes for that byte range. The server relays these frames
// verbatim without ever parsing or buffering the payload.

/** Default chunk size in bytes. Small enough for smooth progress + low
 * per-socket buffering, large enough to keep framing overhead negligible. */
export const DEFAULT_CHUNK_BYTES = 256 * 1024;

/** Beta transfer ceiling. Every chunk is relayed through the server, so each
 * transfer burns real egress bandwidth (~$0.05/GB) — a low cap keeps beta
 * hosting cost bounded, not memory (bytes are streamed, never buffered whole).
 * Raise it (and server.js's copy) once transfers go peer-to-peer or the
 * hosting budget grows. */
export const MAX_TRANSFER_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB (beta)

export type ChunkHeader = {
  type: "chunk";
  transferId: string;
  offset: number;
  length: number;
  isLast: boolean;
};

export function encodeChunkFrame(header: ChunkHeader, payload: Uint8Array): ArrayBuffer {
  const headerBytes = new TextEncoder().encode(JSON.stringify(header));
  const frame = new Uint8Array(4 + headerBytes.byteLength + payload.byteLength);
  const view = new DataView(frame.buffer);
  view.setUint32(0, headerBytes.byteLength, false);
  frame.set(headerBytes, 4);
  frame.set(payload, 4 + headerBytes.byteLength);
  return frame.buffer;
}

export function decodeChunkFrame(buffer: ArrayBuffer): { header: ChunkHeader; payload: Uint8Array } {
  const view = new DataView(buffer);
  const headerLength = view.getUint32(0, false);
  const headerBytes = new Uint8Array(buffer, 4, headerLength);
  const header = JSON.parse(new TextDecoder().decode(headerBytes)) as ChunkHeader;
  const payload = new Uint8Array(buffer, 4 + headerLength);
  return { header, payload };
}

/** Tracks a rolling transfer rate (bytes/sec) using an exponential moving
 * average so speed/ETA readouts stay stable instead of jittering per chunk. */
export class SpeedTracker {
  private lastTimestamp: number;
  private lastBytes: number;
  private smoothedBps = 0;

  constructor(private readonly startBytes = 0, now = performance.now()) {
    this.lastTimestamp = now;
    this.lastBytes = startBytes;
  }

  sample(bytesSoFar: number, now = performance.now()): { speedBps: number; etaSeconds: number | null } {
    const elapsed = (now - this.lastTimestamp) / 1000;
    if (elapsed > 0) {
      const instantBps = (bytesSoFar - this.lastBytes) / elapsed;
      // EMA smoothing: heavier weight on recent samples while damping spikes
      // from bursty backpressure release.
      this.smoothedBps = this.smoothedBps === 0 ? instantBps : this.smoothedBps * 0.7 + instantBps * 0.3;
      this.lastTimestamp = now;
      this.lastBytes = bytesSoFar;
    }
    return { speedBps: Math.max(0, this.smoothedBps), etaSeconds: null };
  }

  get currentBps(): number {
    return Math.max(0, this.smoothedBps);
  }
}

export function estimateEtaSeconds(remainingBytes: number, speedBps: number): number | null {
  if (speedBps <= 0 || remainingBytes <= 0) return null;
  return remainingBytes / speedBps;
}

export function formatSpeed(bytesPerSecond: number): string {
  if (!bytesPerSecond || bytesPerSecond <= 0) return "";
  if (bytesPerSecond < 1024) return `${Math.round(bytesPerSecond)} B/s`;
  if (bytesPerSecond < 1024 * 1024) return `${(bytesPerSecond / 1024).toFixed(0)} KB/s`;
  return `${(bytesPerSecond / (1024 * 1024)).toFixed(1)} MB/s`;
}

export function formatEta(seconds: number | null): string {
  if (seconds == null || !Number.isFinite(seconds) || seconds <= 0) return "";
  if (seconds < 60) return `${Math.ceil(seconds)}s left`;
  const minutes = Math.floor(seconds / 60);
  const secs = Math.round(seconds % 60);
  if (minutes < 60) return `${minutes}m ${secs}s left`;
  const hours = Math.floor(minutes / 60);
  return `${hours}h ${minutes % 60}m left`;
}
