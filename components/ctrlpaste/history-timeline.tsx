import { Check, Clipboard, Image, Laptop } from "lucide-react";
import { historyItems } from "@/lib/data";

const iconFor = { image: Image, clipboard: Clipboard, device: Laptop, check: Check };

export function HistoryTimeline() {
  return <ol className="space-y-0">{historyItems.map((item, index) => { const Icon = iconFor[item.icon as keyof typeof iconFor]; return <li key={`${item.time}-${item.title}`} className="relative flex gap-3 pb-5 last:pb-0"><div className="relative z-10 grid size-8 shrink-0 place-items-center rounded-full border border-cp-border bg-cp-surface text-cp-blue"><Icon className="size-3.5" /></div>{index < historyItems.length - 1 && <span className="absolute top-8 left-4 h-[calc(100%-12px)] w-px bg-cp-border" />}<div className="min-w-0 pt-1"><div className="flex flex-wrap items-baseline gap-x-2"><p className="text-sm font-medium text-cp-app-ink">{item.title}</p><time className="text-[11px] text-cp-slate">{item.time}</time></div><p className="mt-1 text-xs leading-5 text-cp-slate">{item.description}</p></div></li>; })}</ol>;
}
