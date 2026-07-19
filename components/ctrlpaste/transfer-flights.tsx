"use client";

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import type { WorldPoint } from "@/lib/world";
import type { WorldHub } from "@/lib/world-presence";
import type { TransferRecord } from "@/lib/use-hub-connection";

/**
 * Live transfer choreography: animated packets travel between the sender and
 * receiver hubs, positioned by the transfer's REAL progress percentage — the
 * same number the progress bar shows, so world and panel stay in sync. Purely
 * cosmetic: reads direction, progress, size and mime type; never file bytes.
 */

type Phase = "flying" | "complete" | "failed" | "cancelled";

type Flight = {
  id: string;
  from: WorldPoint;
  to: WorldPoint;
  progress: number;
  phase: Phase;
  color: string;
  icon: string;
  streaming: boolean;
};

const COLORS = ["#7C5CFF", "#FF61D6", "#35E0FF", "#FFD166", "#5BE58B"];

/** Files above this stream a packet train instead of a single packet. */
const STREAM_BYTES = 4 * 1024 * 1024;

function mapPhase(status: TransferRecord["status"]): Phase {
  if (status === "complete") return "complete";
  if (status === "failed") return "failed";
  return "flying"; // uploading / sending / receiving / paused
}

/** Pick a packet icon from what the transfer already declares about itself. */
function iconFor(t: TransferRecord): string {
  if (t.kind === "clipboard" || t.kind === "text") return "📋";
  const mime = t.mimeType ?? "";
  if (mime.startsWith("image/")) return "🖼️";
  if (mime.startsWith("video/")) return "🎬";
  if (mime.startsWith("audio/")) return "🎵";
  if (mime.includes("zip") || mime.includes("compressed") || mime.includes("tar")) return "🗜️";
  if (mime.includes("pdf") || mime.startsWith("text/")) return "📄";
  return "📦";
}

/** Real counterpart hub when the session has same-hub peers; stable fallback otherwise. */
function peerPointFor(id: string, sameHubPeers: WorldHub[], ownHub: WorldPoint): WorldPoint {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  if (sameHubPeers.length > 0) {
    const hub = sameHubPeers[hash % sameHubPeers.length];
    return { x: hub.x, y: hub.y };
  }
  const angle = (hash % 360) * (Math.PI / 180);
  return { x: ownHub.x + Math.cos(angle) * 260, y: ownHub.y + Math.sin(angle) * 180 };
}

export function TransferFlights({
  transfers,
  ownDeviceId,
  ownHub,
  peerHubs = [],
}: {
  transfers: TransferRecord[];
  ownDeviceId: string | null;
  ownHub: WorldPoint | null;
  /** Peers in the SAME hub session — the real transfer counterparts. */
  peerHubs?: WorldHub[];
}) {
  const [flights, setFlights] = useState<Record<string, Flight>>({});
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    if (!ownHub) return;
    setFlights(prev => {
      const next = { ...prev };
      const live = new Set(transfers.map(t => t.id));

      for (const t of transfers) {
        if (t.historical) continue;
        const outgoing = t.fromDeviceId === ownDeviceId;
        const peer = peerPointFor(t.id, peerHubs, ownHub);
        const existing = next[t.id];
        next[t.id] = {
          id: t.id,
          from: outgoing ? ownHub : peer,
          to: outgoing ? peer : ownHub,
          // Real progress only — monotonic so late/queued updates never yank the packet backwards.
          progress: Math.max(existing?.progress ?? 0, t.progress || 0),
          phase: mapPhase(t.status),
          color: existing?.color ?? COLORS[Object.keys(prev).length % COLORS.length],
          icon: iconFor(t),
          streaming: (t.byteSize ?? 0) > STREAM_BYTES,
        };
      }

      // A transfer that vanished from the list was cancelled/removed → dissolve it.
      for (const id of Object.keys(next)) {
        if (!live.has(id) && next[id].phase === "flying") next[id] = { ...next[id], phase: "cancelled" };
      }
      return next;
    });
  }, [transfers, ownDeviceId, ownHub, peerHubs]);

  // Once a flight reaches a terminal phase, let its exit animation play, then drop it.
  useEffect(() => {
    for (const flight of Object.values(flights)) {
      if (flight.phase === "flying" || timers.current[flight.id]) continue;
      const linger = flight.phase === "complete" ? 1000 : flight.phase === "failed" ? 1100 : 520;
      timers.current[flight.id] = setTimeout(() => {
        delete timers.current[flight.id];
        setFlights(prev => {
          const next = { ...prev };
          delete next[flight.id];
          return next;
        });
      }, linger);
    }
  }, [flights]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of Object.values(pending)) clearTimeout(timer);
    };
  }, []);

  if (!ownHub) return null;

  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 z-30">
      <AnimatePresence>
        {Object.values(flights).map(flight => {
          const t = Math.min(1, Math.max(0, flight.phase === "complete" ? 1 : flight.progress / 100));
          const x = flight.from.x + (flight.to.x - flight.from.x) * t;
          const y = flight.from.y + (flight.to.y - flight.from.y) * t;
          const arriving = t > 0.92 || flight.phase === "complete";

          const exit =
            flight.phase === "failed"
              ? { opacity: 0, y: 26, rotate: 14, scale: 0.85 }
              : flight.phase === "cancelled"
                ? { opacity: 0, scale: 0.4, filter: "blur(6px)" } // dissolve
                : { opacity: 0, scale: 1.5 }; // complete: pop outward

          return (
            <motion.div key={flight.id} initial={false} exit={{ opacity: 0 }} className="absolute inset-0">
              {/* streaming trail for large files: extra packets spaced along the covered segment */}
              {flight.streaming &&
                flight.phase === "flying" &&
                t > 0.05 &&
                [0.25, 0.5, 0.75].map(fraction => {
                  const tx = flight.from.x + (flight.to.x - flight.from.x) * t * fraction;
                  const ty = flight.from.y + (flight.to.y - flight.from.y) * t * fraction;
                  return (
                    <motion.span
                      key={fraction}
                      className="absolute size-2.5 rounded-full"
                      style={{ background: flight.color, boxShadow: `0 0 10px ${flight.color}` }}
                      initial={{ opacity: 0 }}
                      animate={{ left: tx, top: ty, opacity: [0.3, 0.85, 0.3], scale: [0.7, 1, 0.7] }}
                      transition={{ left: { type: "spring", stiffness: 60, damping: 18 }, top: { type: "spring", stiffness: 60, damping: 18 }, opacity: { duration: 1.2, repeat: Infinity }, scale: { duration: 1.2, repeat: Infinity } }}
                    />
                  );
                })}

              {/* the lead packet — position IS the real progress */}
              <motion.div
                className="absolute -translate-x-1/2 -translate-y-1/2"
                initial={{ opacity: 0, scale: 0.5, left: flight.from.x, top: flight.from.y }}
                animate={{ left: x, top: y, opacity: 1, scale: flight.phase === "complete" ? 1.15 : 1 }}
                exit={exit}
                transition={{ left: { type: "spring", stiffness: 60, damping: 18 }, top: { type: "spring", stiffness: 60, damping: 18 }, default: { duration: 0.35 } }}
              >
                {/* glow trail */}
                <motion.span
                  className="absolute left-1/2 top-1/2 size-12 -translate-x-1/2 -translate-y-1/2 rounded-full blur-md"
                  style={{ background: flight.color, opacity: 0.5 }}
                  animate={{ scale: [1, 1.25, 1], opacity: [0.35, 0.55, 0.35] }}
                  transition={{ duration: 1.4, repeat: Infinity, ease: "easeInOut" }}
                />
                {/* arrival pulse ring */}
                {arriving && (
                  <motion.span
                    className="absolute left-1/2 top-1/2 size-8 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
                    style={{ borderColor: flight.color }}
                    initial={{ scale: 0.6, opacity: 0.9 }}
                    animate={{ scale: 2.4, opacity: 0 }}
                    transition={{ duration: 0.9, repeat: Infinity, ease: "easeOut" }}
                  />
                )}
                {/* success burst on completion */}
                {flight.phase === "complete" &&
                  [0, 1, 2, 3, 4, 5].map(i => {
                    const angle = (i / 6) * Math.PI * 2;
                    return (
                      <motion.span
                        key={i}
                        className="absolute left-1/2 top-1/2 size-1.5 rounded-full"
                        style={{ background: flight.color }}
                        initial={{ x: 0, y: 0, opacity: 1 }}
                        animate={{ x: Math.cos(angle) * 30, y: Math.sin(angle) * 30, opacity: 0, scale: 0.4 }}
                        transition={{ duration: 0.7, ease: "easeOut" }}
                      />
                    );
                  })}
                {/* sparkles */}
                {[0, 1, 2].map(i => (
                  <motion.span
                    key={i}
                    className="absolute left-1/2 top-1/2 size-1 rounded-full bg-white"
                    animate={{ x: [0, (i - 1) * 10], y: [0, -8 - i * 3], opacity: [0.9, 0], scale: [1, 0.3] }}
                    transition={{ duration: 1, repeat: Infinity, delay: i * 0.25, ease: "easeOut" }}
                  />
                ))}
                {/* the packet — typed by mime, contents never shown */}
                <motion.span
                  className="relative grid size-7 place-items-center text-lg drop-shadow-sm"
                  animate={flight.phase === "flying" ? { y: [0, -3, 0], rotate: [-4, 4, -4] } : {}}
                  transition={{ duration: 1.6, repeat: Infinity, ease: "easeInOut" }}
                >
                  {flight.icon}
                </motion.span>
              </motion.div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
