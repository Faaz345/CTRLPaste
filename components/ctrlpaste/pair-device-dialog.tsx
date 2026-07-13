"use client";

import { Check, Clipboard, Laptop, ShieldCheck, Smartphone, Wifi } from "lucide-react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

const cells = [
  1,1,1,1,1,1,1,0,1,0,0,1,0,1,1, 1,0,0,0,0,0,1,1,1,0,1,1,0,1,0, 1,0,1,1,1,0,1,0,1,1,1,0,1,0,1,
  1,0,1,1,1,0,1,1,0,0,1,1,0,1,1, 1,0,1,1,1,0,1,0,1,0,1,0,0,1,0, 1,0,0,0,0,0,1,1,1,0,1,0,1,0,1,
  1,1,1,1,1,1,1,0,1,0,1,1,0,1,1, 0,0,0,1,0,0,1,1,0,0,1,1,0,1,0, 1,1,1,1,1,1,1,1,0,1,0,0,1,1,0,
  1,0,0,0,1,0,1,1,1,0,1,1,1,0,1, 1,0,1,0,0,1,0,1,1,1,1,0,1,0,1, 1,0,1,1,1,0,1,0,0,1,1,1,1,0,1,
  1,0,1,0,1,0,1,0,1,1,0,1,1,0,1, 1,0,1,0,1,1,0,1,1,0,0,1,0,1,1, 1,0,1,0,1,0,1,1,1,0,0,1,1,0,1,
  1,0,0,0,1,0,1,1,0,1,0,0,1,1,1, 1,0,1,1,1,0,1,0,1,1,1,0,1,0,1, 1,0,0,0,1,0,1,1,1,1,1,0,0,1,0,
  1,1,1,1,1,1,1,0,0,1,1,0,1,0,1, 0,1,1,1,0,1,0,0,1,0,1,1,0,1,1, 1,1,1,1,1,1,1,0,1,0,1,1,0,1,1,
];

function QRCode() { return <div className="grid w-44 grid-cols-[repeat(15,minmax(0,1fr))] gap-px rounded-card border border-cp-border bg-white p-2 shadow-xs" aria-label="Pairing QR code">{cells.slice(0, 225).map((cell, index) => <span key={index} className={`aspect-square ${cell ? "bg-[#111827]" : "bg-white"}`} />)}</div>; }

export function PairDeviceDialog({ open, onOpenChange, onPaired }: { open: boolean; onOpenChange: (open: boolean) => void; onPaired: () => void }) {
  return <Dialog open={open} onOpenChange={onOpenChange}><DialogContent title="Pair a device" description="Open CTRLPaste on your phone and scan this QR code." className="max-w-[580px]">
    <div className="grid gap-6 sm:grid-cols-[1fr_184px] sm:items-center"><div><div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-control bg-cp-blue-tint text-cp-blue"><Smartphone className="size-5" /></span><div><p className="text-sm font-medium text-cp-app-ink">CTRLPaste Mobile</p><p className="mt-0.5 text-xs text-cp-slate">iOS and Android · No account required</p></div></div><ol className="mt-5 space-y-3">{["Open CTRLPaste on your phone.", "Tap Pair a desktop, then scan the code.", "Choose what you want to transfer."].map((step, index) => <li key={step} className="flex gap-3 text-sm leading-5 text-cp-slate"><span className="grid size-5 shrink-0 place-items-center rounded-full border border-cp-border bg-cp-surface text-[11px] font-semibold text-cp-app-ink">{index + 1}</span>{step}</li>)}</ol><div className="mt-5 flex items-center gap-2 rounded-control bg-cp-canvas px-3 py-2 text-xs text-cp-slate"><ShieldCheck className="size-4 text-cp-success" />Pairing uses a temporary, encrypted session.</div></div><div className="flex flex-col items-center gap-3"><QRCode /><div className="flex items-center gap-1.5 text-[11px] font-medium text-cp-success"><Wifi className="size-3.5" />Ready to scan</div></div></div>
    <div className="mt-6 grid gap-3 border-t border-cp-border pt-5 sm:grid-cols-[1fr_auto]"><div className="rounded-card border border-cp-border bg-cp-canvas p-3"><div className="flex items-center gap-2"><span className="grid size-7 place-items-center rounded-control bg-cp-surface text-cp-slate"><Laptop className="size-3.5" /></span><div><p className="text-xs font-medium text-cp-app-ink">MacBook Pro</p><p className="text-[11px] text-cp-slate">This desktop · Receiving files</p></div></div></div><Button variant="primary" onClick={() => { onPaired(); onOpenChange(false); }}><Check className="size-4" />I’ve paired my device</Button></div>
    <div className="mt-5 rounded-panel border border-cp-border bg-cp-canvas p-4"><div className="mx-auto w-44 rounded-[20px] border-[5px] border-[#111827] bg-cp-surface p-3 shadow-sm"><div className="mx-auto h-1 w-10 rounded-full bg-[#111827]" /><div className="mt-4 flex items-center justify-between"><span className="text-[11px] font-semibold text-cp-app-ink">CTRLPaste</span><span className="size-2 rounded-full bg-cp-success" /></div><p className="mt-5 text-sm font-semibold tracking-[-0.02em] text-cp-app-ink">Ready to paste.</p><Button variant="primary" size="sm" className="mt-3 w-full"><Clipboard className="size-3.5" />Upload</Button><p className="mt-4 text-[10px] text-cp-slate">Recent · 2 files transferred</p></div></div>
  </DialogContent></Dialog>;
}
