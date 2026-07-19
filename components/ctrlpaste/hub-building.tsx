"use client";

import { motion } from "framer-motion";
import type { CSSProperties } from "react";
import { cn } from "@/lib/utils";

export type HubTone = "purple" | "pink" | "cyan" | "yellow" | "green";

const tones: Record<HubTone, { color: string; flag: string }> = {
  purple: { color: "#7C5CFF", flag: "#FF61D6" },
  pink: { color: "#FF61D6", flag: "#FFD166" },
  cyan: { color: "#35E0FF", flag: "#7C5CFF" },
  yellow: { color: "#FFD166", flag: "#FF61D6" },
  green: { color: "#7DFF9E", flag: "#35E0FF" },
};

export function HubBuilding({
  tone = "purple",
  name,
  avatar,
  status,
  own = false,
  creating = false,
  desaturated = false,
  expiring = false,
  className,
  style,
  onClick,
}: {
  tone?: HubTone;
  name?: string;
  avatar?: string;
  status: string;
  own?: boolean;
  creating?: boolean;
  desaturated?: boolean;
  expiring?: boolean;
  className?: string;
  style?: CSSProperties;
  onClick?: () => void;
}) {
  const palette = tones[tone];
  const isReceiving = status.includes("Receiving");
  const isSending = status.includes("Sending");
  return (
    <button
      type="button"
      data-world-interactive
      data-own-hub={own || undefined}
      onClick={onClick}
      aria-label={`${own ? "Your" : name ?? "Anonymous"} hub. ${status}`}
      // -translate keeps the HOUSE center on the hub's world (x, y), so
      // proximity checks, ceremony overlays, and hub-to-hub lines all agree.
      className={cn("focus-ring group absolute flex -translate-x-1/2 -translate-y-[52px] flex-col items-center text-left", desaturated && "opacity-90 saturate-[0.8]", className)}
      style={{ "--hub-color": expiring ? "#FFD166" : palette.color, "--hub-flag": palette.flag, ...style } as CSSProperties}
    >
      <motion.div
        animate={{ y: [0, -3, 0], rotate: [0, 0.4, 0] }}
        transition={{ duration: 3.4, repeat: Infinity, ease: "easeInOut" }}
        className={cn("relative", creating && "build-rise", (isReceiving || isSending) && "hub-active")}
      >
        <span className="hub-halo" />
        {avatar && (
          <span className="glass-panel absolute -top-4 left-1/2 z-10 grid size-9 -translate-x-1/2 place-items-center rounded-full text-lg shadow-sm" aria-hidden="true">
            {avatar}
          </span>
        )}
        <div className="hub-building">
          <span className="hub-base" />
          <span className="hub-body" />
          <span className="hub-roof" />
          <span className={cn("hub-window left", (isReceiving || isSending) && "hub-window-active")} />
          <span className={cn("hub-window right", (isReceiving || isSending) && "hub-window-active")} />
          <span className="hub-door" />
          <span className="hub-flag" />
        </div>
      </motion.div>
      <span className="glass-panel mt-1.5 inline-flex max-w-36 items-center gap-1.5 rounded-full px-2.5 py-1 text-left shadow-xs">
        <span className={cn("size-2 shrink-0 rounded-full", isReceiving ? "bg-[#35E0FF] shadow-[0_0_8px_#35E0FF]" : isSending ? "bg-[#FF61D6] shadow-[0_0_8px_#FF61D6]" : "bg-[#7DFF9E] shadow-[0_0_8px_#7DFF9E]")} />
        <span className="truncate text-[10px] leading-3 font-semibold text-[#1A1E28]">{own ? "Your hub" : name ?? "Anonymous hub"}</span>
        <span className="sr-only"> — {status}</span>
      </span>
    </button>
  );
}
