"use client";

import { useMemo, useRef, useState } from "react";
import { useFrame, type ThreeEvent } from "@react-three/fiber";
import { Html, RoundedBox } from "@react-three/drei";
import * as THREE from "three";
import {
  TONE_HEX,
  EXPIRING_HEX,
  hubVisualState,
  worldToScene,
  terrainHeightAt,
  SCENE_SCALE,
  ART,
} from "@/lib/world3d";
import type { HubTone } from "@/components/ctrlpaste/hub-building";
import { useNight } from "@/components/ctrlpaste/world3d/night-context";

/**
 * A stylized miniature house — NOT a cube. Composed from a rounded island base,
 * tapered walls, a pitched prism roof, glowing windows, a door, and (for the
 * owner) a waving flag. State drives its look:
 *   idle → pastel, soft windows      receiving → pulsing cyan window glow
 *   sending → warm pulsing glow       offline → dark windows, no glow
 *   own → flag on the ridge           creating → pop-in build animation
 *   expiring → amber tint
 * Hover is a premium, grounded response: a soft outline shell + window/body
 * glow + a tiny scale pop — the building NEVER moves vertically. It sits solidly
 * on the terrain (terrainHeightAt) so it never sinks through the island mesh.
 * Click fires a brief glow pulse (no bounce), a particle burst, and eases the
 * camera in.
 */

export type Hub3DProps = {
  worldX: number;
  worldY: number;
  tone: HubTone;
  name: string;
  status: string;
  own?: boolean;
  creating?: boolean;
  expiring?: boolean;
  offline?: boolean;
  avatar?: string;
  connectedCount?: number;
  onClick?: () => void;
  onPointerDownHub?: (e: ThreeEvent<PointerEvent>) => void;
  onPointerUpHub?: (e: ThreeEvent<PointerEvent>) => void;
};

const HOUSE_BASE_Y = 0; // platform top (kept for clarity; actual base uses terrainHeightAt)

export function Hub3DHouse({
  worldX,
  worldY,
  tone,
  name,
  status,
  own = false,
  creating = false,
  expiring = false,
  offline = false,
  avatar,
  connectedCount = 0,
  onClick,
  onPointerDownHub,
  onPointerUpHub,
}: Hub3DProps) {
  const group = useRef<THREE.Group>(null);
  const flag = useRef<THREE.Mesh>(null);
  const windowMat = useRef<THREE.MeshStandardMaterial>(null);
  const bodyMat = useRef<THREE.MeshStandardMaterial>(null);
  const [hovered, setHovered] = useState(false);
  const night = useNight();
  const pulse = useRef(0); // click glow-pulse timer (replaces the old vertical bounce)
  const grow = useRef(creating ? 0 : 1); // build-rise progress

  const palette = expiring ? EXPIRING_HEX : TONE_HEX[tone];
  const state = hubVisualState(status, offline);
  const pos = useMemo(() => worldToScene(worldX, worldY, HOUSE_BASE_Y), [worldX, worldY]);
  // Sit on the real terrain surface (0 in the flat hub clear-zone; a hill's
  // height if dragged onto one) so the house never sinks through the island.
  const groundY = useMemo(() => terrainHeightAt(pos.x, pos.z), [pos.x, pos.z]);

  const windowBase = offline ? "#3a2f5e" : "#ffe6a3";
  const windowGlow = state === "receiving" ? "#35E0FF" : state === "sending" ? "#FF61D6" : "#ffd166";

  useFrame(({ clock }, delta) => {
    const t = clock.elapsedTime;
    if (!group.current) return;

    // Build-rise: scale + drop in.
    if (grow.current < 1) grow.current = Math.min(1, grow.current + delta * 1.8);
    const rise = easeOutBack(grow.current);

    // Grounded on the terrain — no vertical hover raise, no idle bob, no bounce,
    // no scale pop. The premium hover response is glow + outline + brightness only.
    group.current.position.set(pos.x, groundY, pos.z);
    group.current.scale.setScalar(rise * ART.houseScale);

    // Click glow pulse decays smoothly (no vertical bounce).
    if (pulse.current > 0) pulse.current = Math.max(0, pulse.current - delta * 2.5);

    // Flag wave.
    if (flag.current) flag.current.rotation.z = Math.sin(t * 3 + worldY) * 0.25 - 0.1;

    // Window glow. Day idle = NO glow (windows read as glass). Night idle =
    // warm lit windows. Active transfer states + hover + click pulse always glow.
    if (windowMat.current) {
      let intensity = offline ? 0 : night ? 0.9 : 0;
      if (state === "receiving" || state === "sending") intensity = 0.9 + Math.sin(t * 5) * 0.5;
      if (hovered) intensity += 0.6;
      if (pulse.current > 0) intensity += pulse.current * 1.2;
      windowMat.current.emissiveIntensity = Math.max(0, intensity);
    }
    // Slight body brightness lift on hover (a soft warm read, not a colour flip).
    if (bodyMat.current) bodyMat.current.emissiveIntensity = hovered ? 0.22 : 0;
  });

  const handleClick = (e: ThreeEvent<MouseEvent>) => {
    e.stopPropagation();
    pulse.current = 1;
    onClick?.();
  };

  return (
    <group
      ref={group}
      position={[pos.x, groundY, pos.z]}
      onPointerOver={(e) => { e.stopPropagation(); setHovered(true); document.body.style.cursor = "pointer"; }}
      onPointerOut={() => { setHovered(false); document.body.style.cursor = "auto"; }}
      onClick={handleClick}
      onPointerDown={onPointerDownHub}
      onPointerUp={onPointerUpHub}
    >
      {/* Grass island base — rounded cylinder sitting on the terrain (base at groundY). */}
      <mesh position={[0, 0.35, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[2.1, 2.4, 0.7, 24]} />
        <meshStandardMaterial color="#bdeecb" roughness={0.85} />
      </mesh>
      {/* Soil rim — a shallow dirt lip at ground level (base at groundY, not below
       *  the surface, so the house mound never sinks into the island). */}
      <mesh position={[0, 0.2, 0]} castShadow>
        <cylinderGeometry args={[2.05, 2.2, 0.4, 24]} />
        <meshStandardMaterial color="#8a6a4f" roughness={0.95} />
      </mesh>

      {/* House body — slightly tapered rounded box (not a plain cube). */}
      <RoundedBox args={[2.2, 2.0, 1.9]} radius={0.22} smoothness={4} position={[0, 1.7, 0]} castShadow receiveShadow>
        <meshStandardMaterial ref={bodyMat} color={palette.body} emissive={palette.body} emissiveIntensity={0} roughness={0.55} metalness={0.05} />
      </RoundedBox>

      {/* Soft outline on hover — an inverted-hull shell in the tone's accent
       *  colour. BackSide of a slightly larger rounded box peeks out only at
       *  the silhouette → a premium glow rim (never moves the building). */}
      {hovered && (
        <RoundedBox args={[2.2, 2.0, 1.9]} radius={0.22} smoothness={3} position={[0, 1.7, 0]} scale={1.055}>
          <meshBasicMaterial color={palette.flag} side={THREE.BackSide} transparent opacity={0.5} depthWrite={false} toneMapped={false} />
        </RoundedBox>
      )}

      {/* Pitched roof — a triangular prism via a cone with 4 sides, rotated. */}
      <mesh position={[0, 3.15, 0]} rotation={[0, Math.PI / 4, 0]} castShadow>
        <coneGeometry args={[1.9, 1.4, 4]} />
        <meshStandardMaterial color={palette.roof} roughness={0.5} />
      </mesh>

      {/* Door. */}
      <mesh position={[0, 1.15, 0.96]}>
        <boxGeometry args={[0.55, 0.9, 0.08]} />
        <meshStandardMaterial color={palette.roof} roughness={0.6} />
      </mesh>

      {/* Two round glowing windows. */}
      {[-0.55, 0.55].map((x) => (
        <mesh key={x} position={[x, 1.95, 0.97]}>
          <circleGeometry args={[0.28, 20]} />
          <meshStandardMaterial
            ref={x < 0 ? windowMat : undefined}
            color={windowBase}
            emissive={windowGlow}
            emissiveIntensity={offline || !night ? 0 : 0.9}
            toneMapped={false}
          />
        </mesh>
      ))}

      {/* Owner flag on the ridge. */}
      {own && (
        <group position={[0, 3.9, 0]}>
          <mesh position={[0, 0.5, 0]}>
            <cylinderGeometry args={[0.05, 0.05, 1.1, 8]} />
            <meshStandardMaterial color="#4a3a6e" />
          </mesh>
          <mesh ref={flag} position={[0.4, 0.85, 0]}>
            <planeGeometry args={[0.8, 0.5]} />
            <meshStandardMaterial color={palette.flag} side={THREE.DoubleSide} roughness={0.5} />
          </mesh>
        </group>
      )}

      {/* Persistent floating avatar beside the house — bobs + breathes. */}
      {avatar && (
        <Html position={[1.9, 2.9, 0]} center distanceFactor={22} zIndexRange={[15, 0]} style={{ pointerEvents: "none" }}>
          <div style={{
            width: 34, height: 34, borderRadius: "50%",
            background: "rgba(255,255,255,0.9)",
            display: "grid", placeItems: "center", fontSize: 18,
            boxShadow: "0 6px 16px rgba(74,56,130,0.22)",
            border: "1.5px solid rgba(255,255,255,0.9)",
            animation: "hub3d-breathe 3s ease-in-out infinite",
          }}>{avatar}</div>
        </Html>
      )}

      {/* Floating nameplate on hover. */}
      {hovered && (
        <Html position={[0, 4.6, 0]} center distanceFactor={18} zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
          <div style={{
            background: "rgba(255,255,255,0.82)",
            backdropFilter: "blur(8px)",
            border: "1px solid rgba(255,255,255,0.8)",
            borderRadius: 999,
            padding: "5px 12px",
            fontSize: 13,
            fontWeight: 600,
            color: "#1A1E28",
            whiteSpace: "nowrap",
            boxShadow: "0 8px 20px rgba(74,56,130,0.18)",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}>
            {avatar && <span>{avatar}</span>}
            <span>{own ? "Your hub" : name}</span>
            {connectedCount > 0 && (
              <span style={{ opacity: 0.6, fontWeight: 500 }}>· {connectedCount} online</span>
            )}
          </div>
        </Html>
      )}
    </group>
  );
}

function easeOutBack(x: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

export { SCENE_SCALE };
