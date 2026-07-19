"use client";

import { AnimatePresence, motion } from "framer-motion";
import type { WorldPoint } from "@/lib/world";
import type { WorldHub } from "@/lib/world-presence";

/**
 * Animated relationships between hubs that share a hub session. Instead of
 * static SVG lines, each connection is a stream of flowing particles gliding
 * from one hub to the other and back, so the world reads as a living network.
 * Purely presentational — derived entirely from the live presence roster, so
 * a disconnecting peer's connection vanishes with the same broadcast that
 * removes their hub.
 */

const LINK_COLORS = ["#7C5CFF", "#FF61D6", "#35E0FF", "#FFD166", "#7DFF9E"];

/** Stable subtle color per connection, hashed from the pair's ids. */
function linkColor(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return LINK_COLORS[h % LINK_COLORS.length];
}

type Link = { key: string; from: WorldPoint; to: WorldPoint; color: string };

function buildLinks(ownPoint: WorldPoint | null, ownGroup: string | null, peers: WorldHub[]): Link[] {
  const links: Link[] = [];
  const grouped = new Map<string, { id: string; point: WorldPoint }[]>();
  for (const peer of peers) {
    if (!peer.group) continue;
    if (!grouped.has(peer.group)) grouped.set(peer.group, []);
    grouped.get(peer.group)!.push({ id: peer.id, point: { x: peer.x, y: peer.y } });
  }
  if (ownPoint && ownGroup) {
    if (!grouped.has(ownGroup)) grouped.set(ownGroup, []);
    grouped.get(ownGroup)!.push({ id: "self", point: ownPoint });
  }
  for (const members of grouped.values()) {
    // Connect every pair in the group (hub sessions are small, so this stays cheap).
    for (let i = 0; i < members.length; i++) {
      for (let j = i + 1; j < members.length; j++) {
        const key = [members[i].id, members[j].id].sort().join("~");
        links.push({ key, from: members[i].point, to: members[j].point, color: linkColor(key) });
      }
    }
  }
  return links;
}

function FlowingLink({ link }: { link: Link }) {
  const dx = link.to.x - link.from.x;
  const dy = link.to.y - link.from.y;
  const length = Math.max(1, Math.hypot(dx, dy));
  // Particle count scales with distance, capped to stay lightweight.
  const count = Math.min(7, Math.max(3, Math.round(length / 260)));
  const travel = Math.min(3.2, Math.max(1.6, length / 420));
  return (
    <motion.div
      className="pointer-events-none absolute inset-0"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.25 } }}
      transition={{ duration: 0.5 }}
      aria-hidden="true"
    >
      {/* faint guide thread that draws itself in */}
      <svg className="absolute inset-0 h-full w-full overflow-visible">
        <motion.line
          x1={link.from.x}
          y1={link.from.y}
          x2={link.to.x}
          y2={link.to.y}
          stroke={link.color}
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray="2 10"
          initial={{ pathLength: 0, opacity: 0 }}
          animate={{ pathLength: 1, opacity: 0.35 }}
          transition={{ duration: 0.7, ease: [0.22, 0.8, 0.2, 1] }}
        />
      </svg>
      {/* flowing particles, alternating direction so the link feels two-way */}
      {Array.from({ length: count }).map((_, index) => {
        const reverse = index % 2 === 1;
        const a = reverse ? link.to : link.from;
        const b = reverse ? link.from : link.to;
        return (
          <motion.span
            key={index}
            className="absolute size-2 rounded-full"
            style={{ background: link.color, boxShadow: `0 0 10px ${link.color}` }}
            initial={{ x: a.x, y: a.y, opacity: 0 }}
            animate={{ x: [a.x, b.x], y: [a.y, b.y], opacity: [0, 0.9, 0.9, 0], scale: [0.6, 1, 1, 0.6] }}
            transition={{ duration: travel, delay: (index / count) * travel, repeat: Infinity, ease: "linear" }}
          />
        );
      })}
    </motion.div>
  );
}

export function HubConnections({
  ownPoint,
  ownGroup,
  peers,
}: {
  ownPoint: WorldPoint | null;
  ownGroup: string | null;
  peers: WorldHub[];
}) {
  const links = buildLinks(ownPoint, ownGroup, peers);
  return (
    <div className="pointer-events-none absolute inset-0 z-[5]">
      <AnimatePresence>
        {links.map(link => (
          <FlowingLink key={link.key} link={link} />
        ))}
      </AnimatePresence>
    </div>
  );
}
