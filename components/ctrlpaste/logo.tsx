import Image from "next/image";
import { cn } from "@/lib/utils";
import logoMark from "@/public/logo-mark.png";

/**
 * The mascot mark — the real brand artwork (transparent PNG), the CTRL
 * character holding the paste "V" key. Rendered into a square box so every
 * existing `size` call site keeps its layout; the wide artwork is centered
 * and scaled to fit with `object-contain`.
 */
export function CtrlPasteMark({ size = 48, className }: { size?: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn("relative inline-block shrink-0", className)}
      style={{ width: size, height: size }}
    >
      <Image
        src={logoMark}
        alt=""
        fill
        sizes={`${size}px`}
        priority
        className="object-contain drop-shadow-sm"
      />
    </span>
  );
}

export function CtrlPasteLogo({ compact = false, className }: { compact?: boolean; className?: string }) {
  return (
    <div role="img" aria-label="CTRLPaste" className={cn("mascot-trigger flex items-center gap-2.5", className)}>
      <CtrlPasteMark size={compact ? 38 : 50} className="mascot-react" />
      {!compact && <div aria-hidden="true"><p className="text-[28px] leading-7 font-bold tracking-[-0.06em] text-[#0F1115] dark:text-[#f2f4f8]"><span>CTRL</span><span className="text-[#7C5CFF] dark:text-[#a794ff]">Paste</span></p><p className="mt-1 text-[12px] leading-4 font-medium text-[#6B7280] dark:text-[#9ca3af]">Ctrl + V across devices.</p></div>}
    </div>
  );
}
