"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import { Html } from "@react-three/drei";
import * as THREE from "three";
import { worldToScene } from "@/lib/world3d";
import type { WorldPoint } from "@/lib/world";
import type { WorldHub } from "@/lib/world-presence";
import type { TransferRecord } from "@/lib/use-hub-connection";

/**
 * 3D ports of the four DOM overlays. They consume the SAME data the CSS renderer
 * used (connections/roster, live transfers, ceremony stage, hub code) — only the
 * container changes. Nothing here touches transfer/hub logic.
 */

export type Overlays3DProps = {
  ownPoint: WorldPoint | null;
  ownGroup: string | null;
  peers: WorldHub[];
  transfers: TransferRecord[];
  ownDeviceId: string | null;
  ownHubPosition: WorldPoint | null;
  sameHubPeers: WorldHub[];
  ceremonyStage: number;
  hubCode: string | null;
};

const LINK_COLORS = ["#7C5CFF", "#FF61D6", "#35E0FF", "#FFD166", "#7DFF9E"];
function hashColor(key: string): THREE.Color {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return new THREE.Color(LINK_COLORS[h % LINK_COLORS.length]);
}

/** An arc between two hubs, with particles gliding along it. */
function ConnectionArc({ from, to, color }: { from: WorldPoint; to: WorldPoint; color: THREE.Color }) {
  const a = worldToScene(from.x, from.y, 0.6);
  const b = worldToScene(to.x, to.y, 0.6);
  const mid = a.clone().add(b).multiplyScalar(0.5);
  mid.y += a.distanceTo(b) * 0.28 + 2; // arc height
  const curve = useMemo(() => new THREE.QuadraticBezierCurve3(a, mid, b), [a.x, a.z, b.x, b.z]);
  const geom = useMemo(() => new THREE.BufferGeometry().setFromPoints(curve.getPoints(40)), [curve]);
  const dots = useRef<THREE.Group>(null);

  useFrame(({ clock }) => {
    if (!dots.current) return;
    dots.current.children.forEach((d, i) => {
      const t = ((clock.elapsedTime * 0.25 + i / 4) % 1);
      curve.getPoint(t, d.position as THREE.Vector3);
    });
  });

  return (
    <group>
      <primitive object={new THREE.Line(geom, new THREE.LineDashedMaterial({ color, dashSize: 0.3, gapSize: 0.5, transparent: true, opacity: 0.4 }))} />
      <group ref={dots}>
        {[0, 1, 2, 3].map((i) => (
          <mesh key={i}>
            <sphereGeometry args={[0.18, 10, 10]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.5} toneMapped={false} />
          </mesh>
        ))}
      </group>
    </group>
  );
}

function Connections({ ownPoint, ownGroup, peers }: Pick<Overlays3DProps, "ownPoint" | "ownGroup" | "peers">) {
  const links = useMemo(() => {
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
    const out: { key: string; from: WorldPoint; to: WorldPoint; color: THREE.Color }[] = [];
    for (const members of grouped.values()) {
      for (let i = 0; i < members.length; i++)
        for (let j = i + 1; j < members.length; j++) {
          const key = [members[i].id, members[j].id].sort().join("~");
          out.push({ key, from: members[i].point, to: members[j].point, color: hashColor(key) });
        }
    }
    return out;
  }, [ownPoint, ownGroup, peers]);

  return <>{links.map((l) => <ConnectionArc key={l.key} from={l.from} to={l.to} color={l.color} />)}</>;
}

const T_COLORS = ["#7C5CFF", "#FF61D6", "#35E0FF", "#FFD166", "#5BE58B"];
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

/** A live transfer packet flying from sender→receiver by real progress. */
function Flights({ transfers, ownDeviceId, ownHubPosition, sameHubPeers }: Pick<Overlays3DProps, "transfers" | "ownDeviceId" | "ownHubPosition" | "sameHubPeers">) {
  const bob = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (bob.current) bob.current.children.forEach((c, i) => { c.position.y = 1.4 + Math.sin(clock.elapsedTime * 3 + i) * 0.15; });
  });
  if (!ownHubPosition) return null;
  const active = transfers.filter((t) => !t.historical && t.status !== "complete" && t.status !== "failed");

  return (
    <group ref={bob}>
      {active.map((t, idx) => {
        const outgoing = t.fromDeviceId === ownDeviceId;
        const peer = peerPointFor(t.id, sameHubPeers, ownHubPosition);
        const from = outgoing ? ownHubPosition : peer;
        const to = outgoing ? peer : ownHubPosition;
        const prog = Math.min(1, Math.max(0, (t.progress || 0) / 100));
        const p = { x: from.x + (to.x - from.x) * prog, y: from.y + (to.y - from.y) * prog };
        const v = worldToScene(p.x, p.y, 1.4);
        const color = T_COLORS[idx % T_COLORS.length];
        return (
          <mesh key={t.id} position={[v.x, v.y, v.z]}>
            <sphereGeometry args={[0.35, 14, 14]} />
            <meshStandardMaterial color={color} emissive={color} emissiveIntensity={1.4} toneMapped={false} />
          </mesh>
        );
      })}
    </group>
  );
}

/** Hub-creation ceremony: an expanding ring + rising sparkle burst. */
function Ceremony({ stage, position }: { stage: number; position: WorldPoint }) {
  const ring = useRef<THREE.Mesh>(null);
  const v = worldToScene(position.x, position.y, 0.05);
  useFrame(({ clock }) => {
    if (!ring.current) return;
    const s = 1 + Math.sin(clock.elapsedTime * 3) * 0.4 + stage * 0.5;
    ring.current.scale.setScalar(s);
    (ring.current.material as THREE.MeshBasicMaterial).opacity = 0.5 - stage * 0.08;
  });
  if (stage <= 0 || stage >= 5) return null;
  return (
    <mesh ref={ring} position={[v.x, v.y, v.z]} rotation={[-Math.PI / 2, 0, 0]}>
      <ringGeometry args={[1.6, 2.2, 48]} />
      <meshBasicMaterial color="#7C5CFF" transparent opacity={0.4} side={THREE.DoubleSide} />
    </mesh>
  );
}

/** QR billboard anchored beside the own hub. */
function QR({ position, code }: { position: WorldPoint; code: string | null }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  const joinUrl = code && typeof window !== "undefined" ? `${window.location.origin}/?hub=${encodeURIComponent(code)}` : null;
  useEffect(() => {
    if (!joinUrl) { setDataUrl(null); return; }
    let cancelled = false;
    import("qrcode").then((q) => q.toDataURL(joinUrl, { width: 208, margin: 1 }).then((url) => { if (!cancelled) setDataUrl(url); }));
    return () => { cancelled = true; };
  }, [joinUrl]);
  const v = worldToScene(position.x, position.y, 5);
  return (
    <Html position={[v.x, v.y, v.z]} center distanceFactor={16} zIndexRange={[30, 0]} style={{ pointerEvents: "none" }}>
      <div style={{ background: "rgba(255,255,255,0.9)", backdropFilter: "blur(8px)", borderRadius: 16, padding: 8, boxShadow: "0 10px 26px rgba(74,56,130,0.22)" }}>
        <div style={{ background: "#fff", borderRadius: 10, padding: 6 }}>
          {dataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={dataUrl} alt="QR code to join this hub" width={104} height={104} style={{ borderRadius: 8, display: "block" }} />
          ) : (
            <div style={{ width: 104, height: 104, background: "#EDE9FF", borderRadius: 8 }} />
          )}
        </div>
        <p style={{ margin: "4px 0 0", textAlign: "center", fontSize: 9, fontWeight: 600, color: "#514779" }}>{code ?? "Connecting…"}</p>
      </div>
    </Html>
  );
}

export function Overlays3D(props: Overlays3DProps) {
  const { ownPoint, ownGroup, peers, transfers, ownDeviceId, ownHubPosition, sameHubPeers, ceremonyStage, hubCode } = props;
  return (
    <group>
      <Connections ownPoint={ownPoint} ownGroup={ownGroup} peers={peers} />
      {ownHubPosition && (
        <>
          <Flights transfers={transfers} ownDeviceId={ownDeviceId} ownHubPosition={ownHubPosition} sameHubPeers={sameHubPeers} />
          <Ceremony stage={ceremonyStage} position={ownHubPosition} />
          {ceremonyStage >= 4 && <QR position={{ x: ownHubPosition.x + 120, y: ownHubPosition.y }} code={hubCode} />}
        </>
      )}
    </group>
  );
}
