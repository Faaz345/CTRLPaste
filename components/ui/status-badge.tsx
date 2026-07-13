import { CheckCircle2, CircleDashed, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export function StatusBadge({ status }: { status: "Complete" | "Uploading" | "Processing" | "Connected" }) {
  const config = {
    Complete: { icon: CheckCircle2, classes: "bg-[#dcfce7] text-[#15803d] dark:bg-[#14532d]/55 dark:text-[#86efac]" },
    Connected: { icon: CheckCircle2, classes: "bg-[#dcfce7] text-[#15803d] dark:bg-[#14532d]/55 dark:text-[#86efac]" },
    Uploading: { icon: LoaderCircle, classes: "bg-cp-blue-tint text-cp-blue" },
    Processing: { icon: CircleDashed, classes: "bg-[#fef3c7] text-[#b45309] dark:bg-[#78350f]/55 dark:text-[#fcd34d]" },
  }[status];
  const Icon = config.icon;
  return <span className={cn("inline-flex items-center gap-1 rounded-md px-2 py-1 text-[11px] leading-3 font-medium", config.classes)}><Icon className={cn("size-3", status === "Uploading" && "animate-spin motion-reduce:animate-none")} />{status}</span>;
}

export function ProgressBar({ value, className }: { value: number; className?: string }) {
  return <div className={cn("h-1.5 overflow-hidden rounded-full bg-cp-muted", className)} role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={value}><div className="h-full rounded-full bg-cp-blue transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${value}%` }} /></div>;
}
