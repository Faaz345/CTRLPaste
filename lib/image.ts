"use client";

// This module hosts the codec utilities shared by the (file-type agnostic)
// transfer pipeline -- base64/checksum helpers used for every file kind --
// plus a couple of image-only conveniences (thumbnailing, clipboard image
// copy) that only apply when the transferred file happens to be an image.

/** Matches the server's MAX_TRANSFER_BYTES in server.js. Keep these in sync. */
export const MAX_TRANSFER_BYTES = 50 * 1024 * 1024;

/** Base64 chunk size in characters (~36KB binary per chunk). */
export const CHUNK_SIZE = 48_000;

export type Thumbnail = { dataUrl: string; width: number; height: number };

/** Generates a small JPEG preview (longest edge <= maxDimension) for instant cross-device previews. */
export async function generateThumbnail(file: File, maxDimension = 480, quality = 0.7): Promise<Thumbnail> {
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) {
    // Non-image or unsupported format: fall back to a generic placeholder-less thumbnail.
    return { dataUrl: "", width: 0, height: 0 };
  }
  const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { dataUrl: "", width: 0, height: 0 };
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close?.();
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  return { dataUrl, width, height };
}

/**
 * Converts an ArrayBuffer to base64 without re-encoding/recompressing the
 * underlying bytes -- this is a lossless, reversible text encoding of the
 * exact original binary data (chunked to avoid call-stack limits on large
 * files when spreading into String.fromCharCode).
 */
export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunkSize));
  }
  return btoa(binary);
}

export function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index++) bytes[index] = binary.charCodeAt(index);
  return bytes.buffer;
}

/** SHA-256 checksum (hex) of raw bytes, used to verify sender/receiver integrity after every transfer. */
export async function sha256Hex(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, "0"))
    .join("");
}

/**
 * Reads a file exactly once as raw bytes and derives both the base64 payload
 * (for transfer) and a SHA-256 checksum (for integrity verification) from the
 * same ArrayBuffer -- the original bytes are never decoded, resized, or
 * re-encoded through canvas/image APIs.
 */
export async function readFileForTransfer(file: File): Promise<{ base64: string; checksum: string; byteLength: number }> {
  const buffer = await file.arrayBuffer();
  const [base64, checksum] = await Promise.all([Promise.resolve(arrayBufferToBase64(buffer)), sha256Hex(buffer)]);
  return { base64, checksum, byteLength: buffer.byteLength };
}

/** Splits a base64 string into fixed-size chunks for progressive, resumable-feeling transfer. */
export function chunkBase64(base64: string, chunkSize = CHUNK_SIZE): string[] {
  const chunks: string[] = [];
  for (let index = 0; index < base64.length; index += chunkSize) {
    chunks.push(base64.slice(index, index + chunkSize));
  }
  return chunks.length ? chunks : [""];
}

/** Lightweight signature to catch obvious duplicate sends within a session (not cryptographic). */
export function fileSignature(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export async function copyImageToClipboard(dataUrl: string, mimeType: string): Promise<void> {
  if (!navigator.clipboard || !("write" in navigator.clipboard)) {
    throw new Error("Clipboard copy isn't supported in this browser.");
  }
  const response = await fetch(dataUrl);
  const blob = await response.blob();
  const targetType = blob.type || mimeType || "image/png";
  // Safari/Chrome clipboard writes require an actual image mime type ClipboardItem accepts.
  const item = new ClipboardItem({ [targetType]: blob });
  await navigator.clipboard.write([item]);
}

export function triggerDownload(dataUrl: string, fileName: string) {
  const anchor = document.createElement("a");
  anchor.href = dataUrl;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

export function formatBytes(bytes: number | null): string {
  if (!bytes || bytes <= 0) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}
