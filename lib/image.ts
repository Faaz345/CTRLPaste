"use client";

// Image-only conveniences (thumbnailing, clipboard image copy, downloads).
// These never sit on the hot path of the file-type-agnostic streaming
// transfer pipeline (see lib/transfer-protocol.ts + lib/use-hub-connection.ts) --
// they only apply to how a transferred file is *previewed* once it's here.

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
