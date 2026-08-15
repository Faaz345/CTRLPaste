"use client";

import { useCallback, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  Archive,
  Check,
  Clipboard as ClipboardIcon,
  Copy,
  Download,
  File as FileIcon,
  FileCode,
  FileSpreadsheet,
  FileText,
  Film,
  ImagePlus,
  Loader2,
  Music,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Trash2,
  Users,
  X,
  XCircle,
} from "lucide-react";
import { WorldButton } from "@/components/ctrlpaste/world-button";
import type { HubDevice, TransferRecord } from "@/lib/use-hub-connection";
import { copyImageToClipboard, formatBytes, triggerDownload } from "@/lib/image";
import { formatEta, formatSpeed } from "@/lib/transfer-protocol";
import type { FileKind } from "@/lib/file-kind";
import { cn } from "@/lib/utils";

type Tab = "share" | "transfers" | "devices";

const KIND_ICON: Record<FileKind, typeof FileIcon> = {
  image: ImagePlus,
  video: Film,
  audio: Music,
  pdf: FileText,
  archive: Archive,
  spreadsheet: FileSpreadsheet,
  presentation: FileText,
  code: FileCode,
  text: FileText,
  file: FileIcon,
};

function StatusPill({ transfer }: { transfer: TransferRecord }) {
  if (transfer.status === "failed") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#FEE2E2] dark:bg-[#7f1d1d]/55 px-2 py-0.5 text-[10px] font-semibold text-[#B91C1C] dark:text-[#fecaca]">
        <AlertTriangle className="size-3" />Failed
      </span>
    );
  }
  if (transfer.status === "complete") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#DCFCE7] dark:bg-[#14532d]/55 px-2 py-0.5 text-[10px] font-semibold text-[#15803D] dark:text-[#86efac]">
        <Check className="size-3" />Done
      </span>
    );
  }
  if (transfer.status === "paused") {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-[#FEF3C7] dark:bg-[#78350f]/55 px-2 py-0.5 text-[10px] font-semibold text-[#B45309] dark:text-[#fcd34d]">
        <Pause className="size-3" />Paused {transfer.progress}%
      </span>
    );
  }
  const label = transfer.status === "uploading" ? "Preparing" : transfer.status === "sending" ? "Sending" : "Receiving";
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-[#EDE9FF] dark:bg-[#241f3a] px-2 py-0.5 text-[10px] font-semibold text-[#5B3DE0] dark:text-[#a794ff]">
      <Loader2 className="size-3 animate-spin motion-reduce:animate-none" />
      {label} {transfer.progress}%
    </span>
  );
}

function TransferRow({
  transfer,
  ownDeviceId,
  onRetry,
  onCancel,
  onPause,
  onResume,
  onDelete,
  onCopy,
  copyState,
}: {
  transfer: TransferRecord;
  ownDeviceId: string;
  onRetry: (id: string) => void;
  onCancel: (id: string) => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onDelete: (id: string) => void;
  onCopy: (transfer: TransferRecord) => void;
  copyState: "idle" | "copied" | "error";
}) {
  const isImage = transfer.kind === "image";
  const previewSrc = isImage ? transfer.fullDataUrl ?? transfer.thumbnailDataUrl : null;
  const isOwn = transfer.fromDeviceId === ownDeviceId;
  const canDownload = Boolean(transfer.fullDataUrl ?? transfer.thumbnailDataUrl);
  const canCopy = isImage && canDownload;
  const isActive = transfer.status === "uploading" || transfer.status === "sending" || transfer.status === "receiving" || transfer.status === "paused";
  const isInProgress = transfer.status === "uploading" || transfer.status === "sending" || transfer.status === "receiving";
  const canPauseResume = transfer.direction === "outgoing" && (transfer.status === "sending" || transfer.status === "paused");
  const KindIcon = KIND_ICON[(transfer.kind as FileKind) in KIND_ICON ? (transfer.kind as FileKind) : "file"];
  return (
    <div className="rounded-2xl border border-white/70 dark:border-white/10 bg-white/55 dark:bg-[#1a1e28]/55 p-3">
      <div className="flex items-start gap-3">
        {previewSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={previewSrc} alt={transfer.fileName ?? "Shared file"} className="size-14 shrink-0 rounded-xl border border-white/70 dark:border-white/10 object-cover" />
        ) : (
          <div className="grid size-14 shrink-0 place-items-center rounded-xl bg-[#EDE9FF] dark:bg-[#241f3a] text-[#9992BE] dark:text-[#8b83ab]">
            <KindIcon className="size-5" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <p className="truncate text-xs font-semibold text-[#1A1E28] dark:text-[#f2f4f8]">{transfer.fileName ?? "File"}</p>
            <StatusPill transfer={transfer} />
          </div>
          <p className="mt-0.5 flex items-center gap-1 text-[10px] text-[#9992BE] dark:text-[#8b83ab]">
            {isOwn ? "You" : "Them"} · {formatBytes(transfer.byteSize)}
            {transfer.duplicate && " · sent again"}
            {transfer.historical && !transfer.fullDataUrl && " · preview only (sent while you were away)"}
            {transfer.status === "complete" && transfer.verified && (
              <span className="ml-1 inline-flex items-center gap-0.5 text-[#15803D] dark:text-[#86efac]" title="Checksum verified: byte-for-byte identical to the original">
                <ShieldCheck className="size-3" />verified
              </span>
            )}
          </p>
          {isActive && (
            <div className="mt-2">
              <div className="h-1.5 overflow-hidden rounded-full bg-white/70 dark:bg-white/10">
                <div className="h-full rounded-full bg-[#7C5CFF] dark:bg-[#b9a5ff] transition-[width] duration-200" style={{ width: `${transfer.progress}%` }} />
              </div>
              <p className="mt-1 flex items-center gap-1.5 text-[9px] text-[#9992BE] dark:text-[#8b83ab]">
                <span>{formatBytes(transfer.bytesTransferred)}{transfer.byteSize ? ` / ${formatBytes(transfer.byteSize)}` : ""}</span>
                {isInProgress && transfer.speedBps > 0 && <span>· {formatSpeed(transfer.speedBps)}</span>}
                {isInProgress && transfer.etaSeconds != null && <span>· {formatEta(transfer.etaSeconds)}</span>}
              </p>
            </div>
          )}
          {transfer.status === "failed" && transfer.error && <p className="mt-1 text-[10px] text-[#B91C1C] dark:text-[#fecaca]">{transfer.error}</p>}
        </div>
      </div>
      <div className="mt-2 flex items-center justify-end gap-1 border-t border-white/60 dark:border-white/10 pt-2">
        {canPauseResume && transfer.status === "paused" && (
          <button type="button" onClick={() => onResume(transfer.id)} className="focus-ring flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#5B3DE0] dark:text-[#a794ff] hover:bg-white/70 dark:hover:bg-white/10">
            <Play className="size-3.5" />Resume
          </button>
        )}
        {canPauseResume && transfer.status === "sending" && (
          <button type="button" onClick={() => onPause(transfer.id)} className="focus-ring flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#5B3DE0] dark:text-[#a794ff] hover:bg-white/70 dark:hover:bg-white/10">
            <Pause className="size-3.5" />Pause
          </button>
        )}
        {isInProgress && transfer.direction === "outgoing" && (
          <button type="button" onClick={() => onCancel(transfer.id)} className="focus-ring flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#B91C1C] dark:text-[#fecaca] hover:bg-white/70 dark:hover:bg-white/10">
            <XCircle className="size-3.5" />Cancel
          </button>
        )}
        {transfer.status === "paused" && transfer.direction === "outgoing" && (
          <button type="button" onClick={() => onCancel(transfer.id)} className="focus-ring flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#B91C1C] dark:text-[#fecaca] hover:bg-white/70 dark:hover:bg-white/10">
            <XCircle className="size-3.5" />Cancel
          </button>
        )}
        {transfer.status === "failed" && transfer.direction === "outgoing" && (
          <button type="button" onClick={() => onRetry(transfer.id)} className="focus-ring flex h-8 items-center gap-1 rounded-lg px-2 text-[11px] font-medium text-[#5B3DE0] dark:text-[#a794ff] hover:bg-white/70 dark:hover:bg-white/10">
            <RotateCcw className="size-3.5" />Retry
          </button>
        )}
        {canDownload && (
          <button type="button" onClick={() => triggerDownload((transfer.fullDataUrl ?? transfer.thumbnailDataUrl) as string, transfer.fileName ?? "file")} className="focus-ring grid size-8 place-items-center rounded-lg text-[#5B3DE0] dark:text-[#a794ff] hover:bg-white/70 dark:hover:bg-white/10" aria-label="Download">
            <Download className="size-4" />
          </button>
        )}
        {canCopy && (
          <button type="button" onClick={() => onCopy(transfer)} className="focus-ring grid size-8 place-items-center rounded-lg text-[#5B3DE0] dark:text-[#a794ff] hover:bg-white/70 dark:hover:bg-white/10" aria-label="Copy image">
            {copyState === "copied" ? <Check className="size-4 text-[#15803D] dark:text-[#86efac]" /> : <Copy className="size-4" />}
          </button>
        )}
        <button type="button" onClick={() => onDelete(transfer.id)} className="focus-ring grid size-8 place-items-center rounded-lg text-[#B91C1C] dark:text-[#fecaca] hover:bg-white/70 dark:hover:bg-white/10" aria-label="Delete from this session">
          <Trash2 className="size-4" />
        </button>
      </div>
    </div>
  );
}

export function HubPanel({
  open,
  onClose,
  hubCode,
  connectionStatus,
  devices,
  transfers,
  ownDeviceId,
  onSendFiles,
  onRetry,
  onCancel,
  onPause,
  onResume,
  onDelete,
}: {
  open: boolean;
  onClose: () => void;
  hubCode: string | null;
  connectionStatus: string;
  devices: HubDevice[];
  transfers: TransferRecord[];
  ownDeviceId: string;
  onSendFiles: (files: File[]) => void;
  onRetry: (id: string) => void;
  onCancel: (id: string) => void;
  onPause: (id: string) => void;
  onResume: (id: string) => void;
  onDelete: (id: string) => void;
}) {
  const [tab, setTab] = useState<Tab>("share");
  const [dragging, setDragging] = useState(false);
  const [copyStateId, setCopyStateId] = useState<{ id: string; state: "idle" | "copied" | "error" } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleCopy = useCallback(async (transfer: TransferRecord) => {
    const source = transfer.fullDataUrl ?? transfer.thumbnailDataUrl;
    if (!source) return;
    try {
      await copyImageToClipboard(source, transfer.mimeType ?? "image/png");
      setCopyStateId({ id: transfer.id, state: "copied" });
    } catch {
      setCopyStateId({ id: transfer.id, state: "error" });
    }
    window.setTimeout(() => setCopyStateId(null), 1800);
  }, []);

  if (!open) return null;

  return (
    <motion.div
      role="dialog"
      aria-label="Hub panel"
      initial={{ x: 24, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 24, opacity: 0 }}
      transition={{ duration: 0.28, ease: [0.22, 0.8, 0.2, 1] }}
      className="glass-panel fixed top-4 right-4 bottom-4 z-[65] flex w-full max-w-sm flex-col overflow-hidden rounded-[26px] sm:w-[400px]"
    >
      <div className="flex items-center justify-between border-b border-white/60 dark:border-white/10 px-4 py-3">
        <div>
          <p className="text-xs font-bold tracking-wide text-[#5B3DE0] dark:text-[#a794ff]">{hubCode ?? "Connecting\u2026"}</p>
          <p className="text-[10px] text-[#9992BE] dark:text-[#8b83ab]">{connectionStatus === "connected" ? "Live" : connectionStatus === "reconnecting" ? "Reconnecting\u2026" : connectionStatus}</p>
        </div>
        <button type="button" onClick={onClose} className="focus-ring grid size-8 place-items-center rounded-lg text-[#625884] dark:text-[#b3abcf] hover:bg-white/70 dark:hover:bg-white/10" aria-label="Close hub panel">
          <X className="size-4" />
        </button>
      </div>

      <div className="flex border-b border-white/60 dark:border-white/10 px-2 pt-2">
        {(
          [
            ["share", "Share"],
            ["transfers", `Transfers${transfers.length ? ` (${transfers.length})` : ""}`],
            ["devices", `Devices (${devices.length})`],
          ] as [Tab, string][]
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={cn(
              "focus-ring flex-1 rounded-t-lg px-2 py-2 text-xs font-semibold transition-colors",
              tab === id ? "border-b-2 border-[#7C5CFF] text-[#5B3DE0] dark:text-[#a794ff]" : "border-b-2 border-transparent text-[#9992BE] dark:text-[#8b83ab] hover:text-[#5B3DE0] dark:hover:text-[#a794ff]",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {tab === "share" && (
          <div className="space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="sr-only"
              onChange={event => {
                const files = Array.from(event.target.files ?? []);
                if (files.length) onSendFiles(files);
                event.target.value = "";
              }}
            />
            <div
              onDragOver={event => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={event => {
                event.preventDefault();
                setDragging(false);
                const files = Array.from(event.dataTransfer.files ?? []);
                if (files.length) onSendFiles(files);
              }}
              className={cn(
                "flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed p-6 text-center transition-colors",
                dragging ? "border-[#7C5CFF] dark:border-[#b9a5ff] bg-[#EDE9FF] dark:bg-[#241f3a]" : "border-[#DCD6FF] dark:border-[#37325a] bg-white/40 dark:bg-[#1a1e28]/40",
              )}
            >
              <FileIcon className="size-6 text-[#7C5CFF] dark:text-[#b9a5ff]" />
              <p className="text-xs font-semibold text-[#1A1E28] dark:text-[#f2f4f8]">Drop files here</p>
              <p className="text-[11px] text-[#9992BE] dark:text-[#8b83ab]">or paste with Ctrl/Cmd+V anywhere</p>
              <WorldButton className="mt-2" onClick={() => fileInputRef.current?.click()}>
                Choose files
              </WorldButton>
            </div>
            <p className="flex items-center gap-1.5 text-[10px] text-[#9992BE] dark:text-[#8b83ab]">
              <ClipboardIcon className="size-3" />Files move directly between your devices. Nothing is stored after the session.
            </p>
          </div>
        )}

        {tab === "transfers" && (
          <div className="space-y-2">
            {transfers.length === 0 && <p className="py-8 text-center text-xs text-[#9992BE] dark:text-[#8b83ab]">No transfers yet. Send a file to get started.</p>}
            {transfers.map(transfer => (
              <TransferRow
                key={transfer.id}
                transfer={transfer}
                ownDeviceId={ownDeviceId}
                onRetry={onRetry}
                onCancel={onCancel}
                onPause={onPause}
                onResume={onResume}
                onDelete={onDelete}
                onCopy={handleCopy}
                copyState={copyStateId?.id === transfer.id ? copyStateId.state : "idle"}
              />
            ))}
          </div>
        )}

        {tab === "devices" && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-wide text-[#9992BE] dark:text-[#8b83ab]">
              <Users className="size-3.5" />CONNECTED
            </div>
            {devices.map(device => (
              <div key={device.id} className="flex items-center gap-2 rounded-xl bg-white/50 dark:bg-[#1a1e28]/50 px-3 py-2 text-xs text-[#514779] dark:text-[#a49dc4]">
                <span className={cn("size-2 rounded-full", device.connected ? "bg-[#22C55E] shadow-[0_0_6px_#22C55E]" : "bg-[#D1D5DB] dark:bg-[#3a4050]")} />
                <span className="font-medium text-[#1A1E28] dark:text-[#f2f4f8]">{device.label}</span>
                {device.id === ownDeviceId && <span className="text-[10px] text-[#9992BE] dark:text-[#8b83ab]">(you)</span>}
                <span className="ml-auto text-[10px] uppercase text-[#9992BE] dark:text-[#8b83ab]">{device.role}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </motion.div>
  );
}
