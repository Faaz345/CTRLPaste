"use client";

import * as THREE from "three";
import { ART, terrainHeightAt, POND_WATER_Y } from "@/lib/world3d";

/**
 * Handcrafted terrain accents — the ground itself (hills, plateaus, beach, pond
 * basins) is now baked into the island heightfield displaced by terrainHeightAt
 * (platform.tsx), the single source of truth. What remains here is the
 * decorative layer authored in ART.terrain (scene-space [x,z]): stacked rock
 * formations + the pond water surface. Everything samples terrainHeightAt so
 * nothing can sink into or float above the ground. Nothing here is interactive
 * — the raycast ground plane in world-scene is untouched.
 */

/** Layered rock formation — a craggy hero boulder + stacked caps + scattered
 *  base shards. Detail-1 icosahedron on the hero for a sharper silhouette. */
function RockFormation({ pos, scale }: { pos: [number, number]; scale: number }) {
  const c = ART.terrain;
  // Settle the stack ON the final terrain (embedded slightly so the shards bite
  // into the ground instead of balancing on a point).
  const gy = terrainHeightAt(pos[0], pos[1]) - 0.12;
  return (
    <group position={[pos[0], gy, pos[1]]} scale={scale}>
      <mesh position={[0, 0.6, 0]} rotation={[0.3, 0.6, 0.1]} castShadow receiveShadow>
        <icosahedronGeometry args={[1.15, 1]} />
        <meshStandardMaterial color={c.rock} roughness={0.95} flatShading />
      </mesh>
      <mesh position={[0.75, 1.4, 0.2]} rotation={[0.5, 0.2, 0.4]} castShadow>
        <dodecahedronGeometry args={[0.7, 0]} />
        <meshStandardMaterial color={c.rockDeep} roughness={0.95} flatShading />
      </mesh>
      <mesh position={[-0.5, 1.6, -0.3]} rotation={[0.2, 0.9, 0.2]} castShadow>
        <icosahedronGeometry args={[0.55, 0]} />
        <meshStandardMaterial color={c.rock} roughness={0.95} flatShading />
      </mesh>
      {/* Shoulder boulder + a leaning slab so the stack reads as a real crag,
       *  not three blobs on a ball. */}
      <mesh position={[-0.95, 0.42, 0.6]} rotation={[0.35, 1.6, 0.15]} castShadow receiveShadow>
        <dodecahedronGeometry args={[0.62, 0]} />
        <meshStandardMaterial color={c.rock} roughness={0.95} flatShading />
      </mesh>
      <mesh position={[0.45, 0.5, -0.8]} rotation={[0.55, 0.4, 0.5]} castShadow receiveShadow>
        <boxGeometry args={[0.9, 0.5, 0.55]} />
        <meshStandardMaterial color={c.rockDeep} roughness={0.95} flatShading />
      </mesh>
      {/* Mossy foothold — a green bite at the base so the rock grows out of
       *  the grass instead of balancing on it. */}
      <mesh position={[0.8, 0.14, 0.85]} rotation={[0.2, 0.7, 0.1]} receiveShadow>
        <icosahedronGeometry args={[0.4, 1]} />
        <meshStandardMaterial color={c.grassMid} roughness={0.9} flatShading />
      </mesh>
      {/* Scattered base shards — a settled, fractured footing. */}
      <mesh position={[1.2, 0.22, 0.5]} rotation={[0.4, 0.8, 0.3]} castShadow receiveShadow>
        <dodecahedronGeometry args={[0.4, 0]} />
        <meshStandardMaterial color={c.rockDeep} roughness={0.95} flatShading />
      </mesh>
      <mesh position={[-1.1, 0.18, -0.4]} rotation={[0.2, 1.2, 0.4]} castShadow receiveShadow>
        <icosahedronGeometry args={[0.35, 0]} />
        <meshStandardMaterial color={c.rock} roughness={0.95} flatShading />
      </mesh>
      <mesh position={[-1.5, 0.13, 0.35]} rotation={[0.5, 0.3, 0.6]} castShadow receiveShadow>
        <dodecahedronGeometry args={[0.26, 0]} />
        <meshStandardMaterial color={c.rockDeep} roughness={0.95} flatShading />
      </mesh>
    </group>
  );
}

/** Smooth pond basin — just the water surface now: the dip itself (down to the
 *  basin floor) is part of the terrain heightfield, so the shore blends instead
 *  of carrying a geometric rim ring. The disc rides at the shared POND_WATER_Y,
 *  slightly oversized so its edge hides under the banked terrain. */
function PondBasin({ pos, radius }: { pos: [number, number]; radius: number }) {
  const c = ART.terrain;
  return (
    <mesh position={[pos[0], POND_WATER_Y, pos[1]]} rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
      <circleGeometry args={[radius * 1.05, 48]} />
      <meshStandardMaterial color={c.water} roughness={0.12} metalness={0.25} transparent opacity={0.82} />
    </mesh>
  );
}

export function Terrain() {
  const t = ART.terrain;
  return (
    <group>
      {t.rockFormations.map((r, i) => <RockFormation key={`rock-${i}`} {...r} />)}
      {t.ponds.map((p, i) => <PondBasin key={`pond-${i}`} {...p} />)}
    </group>
  );
}
