import { Check, ClipboardCopy, Code2, ExternalLink, Type } from "lucide-react";
import { IconButton } from "@/components/ui/button";

const iconFor = { code: Code2, link: ExternalLink, text: Type };

export function ClipboardCard({ item, onCopy }: { item: { id: string; label: string; detail: string; kind: "code" | "link" | "text" }; onCopy: (message: string) => void }) {
  const Icon = iconFor[item.kind];
  return <article className="group rounded-card border border-cp-border bg-cp-surface p-3 shadow-xs transition-[border-color,box-shadow] duration-200 hover:border-cp-border-strong hover:shadow-sm"><div className="flex items-start gap-3"><span className="grid size-8 shrink-0 place-items-center rounded-control bg-cp-muted text-cp-slate"><Icon className="size-4" /></span><div className="min-w-0 flex-1"><p className="truncate text-sm font-medium text-cp-app-ink">{item.label}</p><p className="mt-1 text-[11px] leading-4 text-cp-slate">{item.detail}</p></div><IconButton label="Copy clipboard item" onClick={() => onCopy("Clipboard item copied.")} className="opacity-100 sm:opacity-0 sm:group-hover:opacity-100"><ClipboardCopy className="size-3.5" /></IconButton></div></article>;
}

export function ClipboardEmpty() { return <div className="grid min-h-48 place-items-center rounded-card border border-dashed border-cp-border-strong bg-cp-canvas p-6 text-center"><div><span className="mx-auto mb-3 grid size-10 place-items-center rounded-control bg-cp-blue-tint text-cp-blue"><Check className="size-5" /></span><p className="text-sm font-medium text-cp-app-ink">Clipboard is ready</p><p className="mt-1 text-xs text-cp-slate">Anything copied on a paired device appears here.</p></div></div>; }
