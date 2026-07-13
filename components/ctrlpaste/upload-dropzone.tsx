"use client";

import { useRef, useState } from "react";
import { ArrowUpToLine, FileImage, FolderOpen, UploadCloud } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/lib/utils";

export function UploadDropzone({ onUpload }: { onUpload: (message: string) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const addFile = (next: File | undefined) => {
    if (!next) return;
    setFile(next);
    onUpload(`${next.name} is ready to transfer.`);
  };
  return (
    <div className={`relative overflow-hidden rounded-card border border-dashed p-4 transition-[border-color,background-color] duration-200 ${dragging ? "border-cp-blue bg-cp-blue-tint" : "border-cp-border-strong bg-cp-canvas"}`} onDragOver={(event) => { event.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)} onDrop={(event) => { event.preventDefault(); setDragging(false); addFile(event.dataTransfer.files[0]); }}>
      <input ref={inputRef} type="file" className="sr-only" onChange={(event) => addFile(event.target.files?.[0])} />
      {file ? <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-control bg-cp-blue-tint text-cp-blue"><FileImage className="size-5" /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-cp-app-ink">{file.name}</p><p className="mt-0.5 text-xs text-cp-slate">{formatBytes(file.size)} · Ready to upload</p></div><Button size="sm" variant="primary" onClick={() => onUpload("Upload started. We’ll notify you when it’s done.")}><ArrowUpToLine className="size-3.5" />Upload</Button></div> : <div className="flex flex-col items-center py-3 text-center sm:flex-row sm:text-left"><span className="mb-3 grid size-10 shrink-0 place-items-center rounded-control bg-cp-blue-tint text-cp-blue sm:mr-3 sm:mb-0"><UploadCloud className="size-5" /></span><div className="min-w-0 flex-1"><p className="text-sm font-medium text-cp-app-ink">Drop anything here to send it</p><p className="mt-1 text-xs text-cp-slate">Images, videos, text and files. Up to 2 GB per transfer.</p></div><Button size="sm" variant="secondary" className="mt-3 sm:mt-0" onClick={() => inputRef.current?.click()}><FolderOpen className="size-3.5" />Browse files</Button></div>}
    </div>
  );
}
