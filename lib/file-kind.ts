/**
 * Generic file-type classification used only for choosing an icon/preview in
 * the UI. It never affects how bytes move through the transfer pipeline --
 * every kind flows through the exact same chunked binary relay.
 */
export type FileKind = "image" | "video" | "audio" | "pdf" | "archive" | "spreadsheet" | "presentation" | "code" | "text" | "file";

const EXTENSION_KIND: Record<string, FileKind> = {
  zip: "archive", rar: "archive", "7z": "archive", tar: "archive", gz: "archive", bz2: "archive", xz: "archive",
  pdf: "pdf",
  doc: "text", docx: "text", txt: "text", md: "text", rtf: "text", odt: "text",
  xls: "spreadsheet", xlsx: "spreadsheet", csv: "spreadsheet", ods: "spreadsheet",
  ppt: "presentation", pptx: "presentation", odp: "presentation",
  js: "code", mjs: "code", ts: "code", tsx: "code", jsx: "code", json: "code", py: "code",
  java: "code", c: "code", cpp: "code", h: "code", html: "code", css: "code", sh: "code",
  go: "code", rb: "code", rs: "code", php: "code", yml: "code", yaml: "code", toml: "code", sql: "code",
};

/** Returns the file extension (lowercase, no dot) or an empty string. */
export function fileExtension(fileName: string): string {
  const dot = fileName.lastIndexOf(".");
  return dot > 0 ? fileName.slice(dot + 1).toLowerCase() : "";
}

export function detectFileKind(mimeType: string | null | undefined, fileName: string): FileKind {
  const type = (mimeType || "").toLowerCase();
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  if (type === "application/pdf") return "pdf";
  if (type.includes("zip") || type.includes("compressed") || type.includes("archive") || type.includes("tar")) return "archive";
  if (type.startsWith("text/") || type === "application/json") return "text";
  const extensionKind = EXTENSION_KIND[fileExtension(fileName)];
  return extensionKind ?? "file";
}
