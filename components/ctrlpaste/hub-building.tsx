"use client";

import { motion } from "framer-motion";
import type { CSSProperties } from "react";
import { Box3D, ContactShadow, GableRoof3D } from "@/components/ctrlpaste/box3d";
import { cn } from "@/lib/utils";

export type HubTone = "purple" | "pink" | "cyan" | "yellow" | "green";

const tones: Record<HubTone, { color: string; flag: string }> = {
  purple: { color: "#7C5CFF", flag: "#FF61D6" },
  pink: { color: "#FF61D6", flag: "#FFD166" },
  cyan: { color: "#35E0FF", flag: "#7C5CFF" },
  yellow: { color: "#FFD166", flag: "#FF61D6" },
  green: { color: "#7DFF9E", flag: "#35E0FF" },
};

/** Real volumetric house geometry (world units), all measured in +Z from the
 * ground plane (z=0). The plinth is the grass island; walls stack on it; a
 * pitched roof caps them. Nothing here counter-rotates — the world's own tilt
 * (applied by the tilt wrapper in world-canvas) is what reveals the walls, roof,
 * and depth. This is the difference between a real 3D solid and a billboard. */
const PLINTH = { W: 72, D: 66, H: 12 };
const WALL = { W: 58, D: 50, H: 62 };
const ROOF_PEAK = 34;
const WALL_TOP = PLINTH.H + WALL.H; // absolute z of the eaves
const RIDGE_Z = WALL_TOP + ROOF_PEAK; // absolute z of the roof ridge
const TRIM = "#34255e";

/** The door + windows painted on the wall's front (−y) face. That face is
 * rotateX(90deg), so its local TOP edge maps to the plinth (ground) and larger
 * `top` values climb toward the eaves — door at the bottom, windows above. */
function HouseFront({ active }: { active: boolean }) {
  const glow = active ? "0 0 16px rgb(255 209 102 / 0.98)" : "0 0 11px rgb(255 209 102 / 0.75)";
  const lit: CSSProperties = { position: "absolute", background: "#ffd166", border: `2px solid ${TRIM}`, boxShadow: glow };
  return (
    <>
      {/* Door, sitting on the plinth (local top ≈ ground). */}
      <span style={{ ...lit, top: 3, left: "50%", width: 15, height: 20, marginLeft: -7.5, borderRadius: "7px 7px 3px 3px" }} />
      {/* Two round windows above the door. */}
      <span style={{ ...lit, top: 22, left: 9, width: 12, height: 12, borderRadius: "50%" }} className={active ? "hub-window-active" : undefined} />
      <span style={{ ...lit, top: 22, right: 9, width: 12, height: 12, borderRadius: "50%" }} className={active ? "hub-window-active" : undefined} />
    </>
  );
}

/** A real volumetric house for 3D map mode: a grass plinth, standing walls with
 * lit/shaded faces, a pitched roof, a chimney, and a ridge flag — all built in
 * +Z on the ground plane, NO counter-rotation. The world tilt does the rest. */
function Hub3DHouse({ color, flag, active }: { color: string; flag: string; active: boolean }) {
  return (
    <div style={{ position: "absolute", left: "50%", top: "50%", width: 0, height: 0, transformStyle: "preserve-3d" }}>
      <ContactShadow w={PLINTH.W + 18} d={PLINTH.D + 14} opacity={0.3} />
      {/* Grass island the house stands on. */}
      <Box3D w={PLINTH.W} d={PLINTH.D} h={PLINTH.H} color="#7ed98f" radius={14} topRadius={24} />
      {/* Walls. */}
      <Box3D w={WALL.W} d={WALL.D} h={WALL.H} z0={PLINTH.H} color={color} radius={4} faces={{ front: <HouseFront active={active} /> }} />
      {/* Pitched roof. */}
      <GableRoof3D w={WALL.W} d={WALL.D} wallH={WALL_TOP} peak={ROOF_PEAK} color={flag} overhang={4} />
      {/* Chimney — a small box straddling the rear roof slope. */}
      <Box3D w={9} d={9} h={16} z0={WALL_TOP - 2} color={`color-mix(in srgb, ${color} 60%, #32255a)`} radius={1} topInsetShadow={false} />
      {/* Ridge flag: a thin standing pole at the peak with a waving pennant. */}
      <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transformStyle: "preserve-3d", transform: `translateZ(${RIDGE_Z}px)` }}>
        <div style={{ position: "absolute", left: -1.25, top: -22, width: 2.5, height: 22, background: TRIM, borderRadius: 2, transform: "rotateX(90deg)", transformOrigin: "50% 100%" }}>
          <span className="hub-flag-wave" style={{ position: "absolute", top: 1, left: 2.5, width: 15, height: 11, borderRadius: "2px 7px 7px 2px", background: flag, boxShadow: "0 3px 8px rgb(52 37 94 / 0.25)" }} />
        </div>
      </div>
    </div>
  );
}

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
  tiltDeg = 0,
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
  /** When >0 (3D map mode), counter-rotate the house by this angle so it
   * stands upright out of the tilted ground instead of lying flat on it. */
  tiltDeg?: number;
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
      style={{ "--hub-color": expiring ? "#FFD166" : palette.color, "--hub-flag": palette.flag, ...(tiltDeg ? { transformStyle: "preserve-3d" } : null), ...style } as CSSProperties}
    >
      <motion.div
        animate={{ y: [0, -3, 0], rotate: [0, 0.4, 0] }}
        transition={{ duration: 3.4, repeat: Infinity, ease: "easeInOut" }}
        className={cn("relative", creating && "build-rise", (isReceiving || isSending) && "hub-active")}
        style={tiltDeg ? { transformStyle: "preserve-3d" } : undefined}
      >
        {!tiltDeg && <span className="hub-halo" />}
        {avatar && (
          <span className="glass-panel absolute -top-4 left-1/2 z-10 grid size-9 -translate-x-1/2 place-items-center rounded-full text-lg shadow-sm" aria-hidden="true">
            {avatar}
          </span>
        )}
        {tiltDeg ? (
          // Real 3D volumetric house: a preserve-3d box whose faces build in +Z
          // and are revealed by the world tilt. No transform/filter here — a
          // drop-shadow or 2D transform would flatten the 3D context.
          <div style={{ position: "relative", width: 110, height: 112, transform: "none", filter: "none", transformStyle: "preserve-3d" }}>
            <Hub3DHouse color={expiring ? "#FFD166" : palette.color} flag={palette.flag} active={isReceiving || isSending} />
          </div>
        ) : (
          <div className="hub-building">
            <span className="hub-base" />
            <span className="hub-body" />
            <span className="hub-roof" />
            <span className={cn("hub-window left", (isReceiving || isSending) && "hub-window-active")} />
            <span className={cn("hub-window right", (isReceiving || isSending) && "hub-window-active")} />
            <span className="hub-door" />
            <span className="hub-flag" />
          </div>
        )}
      </motion.div>
      <span
        className="glass-panel mt-1.5 inline-flex max-w-36 items-center gap-1.5 rounded-full px-2.5 py-1 text-left shadow-xs"
        style={tiltDeg ? { transform: `rotateX(${-tiltDeg}deg)`, transformOrigin: "50% 0%" } : undefined}
      >
        <span className={cn("size-2 shrink-0 rounded-full", isReceiving ? "bg-[#35E0FF] shadow-[0_0_8px_#35E0FF]" : isSending ? "bg-[#FF61D6] shadow-[0_0_8px_#FF61D6]" : "bg-[#7DFF9E] shadow-[0_0_8px_#7DFF9E]")} />
        <span className="truncate text-[10px] leading-3 font-semibold text-[#1A1E28] dark:text-[#f2f4f8]">{own ? "Your hub" : name ?? "Anonymous hub"}</span>
        <span className="sr-only"> — {status}</span>
      </span>
    </button>
  );
}
