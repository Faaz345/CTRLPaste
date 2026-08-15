"use client";

import { useMemo } from "react";
import * as THREE from "three";
import { PLATFORM_W, PLATFORM_D, ART, terrainHeightAt, coastRadiusAt } from "@/lib/world3d";

/** Island variant theme type — controls terrain and underside color palette */
export type IslandVariant = "meadow" | "forest" | "desert" | "rocky" | "crystal";

/**
 * The landmass the whole diorama sits on. ONE continuous terrain with an organic
 * (non-rectangular) outline, rolling grass hills, dirt and rock — extending to
 * the platform edges so there is no ocean, shoreline or cliff visible.
 *
 * Visual only: the grass top stays at y = 0 (world objects place onto it), and the
 * coordinate footprint (PLATFORM_W/D used by raycast + worldToScene centering) is
 * unchanged. The coastline is deterministic (fixed harmonics) so it never shifts.
 *
 * Accepts an optional `variant` prop to apply different environmental themes
 * (forest, desert, rocky, crystal) while preserving the same island silhouette. */

/** Check if a scene-space point is inside the organic island outline */
function isInsideIsland(x: number, z: number, halfW: number, halfH: number): boolean {
  const a = Math.atan2(z / halfH, x / halfW);
  const rv = Math.hypot(x / halfW, z / halfH);
  const coastN = coastRadiusAt(a);
  // Slight margin so exterior vertices fully clear the coastline
  return rv < coastN * 0.98;
}

/** Organic island outline: an ellipse perturbed by the shared coastRadiusAt()
 *  harmonics + named lobes → coves, peninsulas, a rocky headland and a broad
 *  beach, asymmetric so no side mirrors another. Built in the shape's XY plane. */
function islandShape(halfW: number, halfH: number, points: number): THREE.Shape {
  const shape = new THREE.Shape();
  for (let i = 0; i <= points; i++) {
    const a = (i / points) * Math.PI * 2;
    const n = coastRadiusAt(a);
    const x = Math.cos(a) * halfW * n;
    const y = Math.sin(a) * halfH * n;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  shape.closePath();
  return shape;
}

/** Floating Island configuration — single main island only. All secondary islands have been
 *  removed. The main island is expanded to provide substantial space for additional hubs,
 *  paths, buildings and villagers while maintaining a clean organic silhouette. */
export const FLOATING_ISLANDS = [
  { id: "main", variant: "meadow" as IslandVariant, pos: [0, 0, 0] as [number, number, number], scale: 1.0 },
];

export function Platform({ variant = "meadow", position = [0, 0, 0], scale = 1.0 }: { 
  variant?: IslandVariant;
  position?: [number, number, number];
  scale?: number;
}) {
  const I = ART.island;
  const theme = I.variants[variant]; // themed color palette
  const halfW = (PLATFORM_W * I.overhang) / 2;
  const halfH = (PLATFORM_D * I.overhang) / 2;

  // One organic outline, reused for terrain + underside.
  const shape = useMemo(() => islandShape(halfW, halfH, I.coastPoints), [halfW, halfH, I.coastPoints]);

  // The land surface — ONE subdivided heightfield displaced by terrainHeightAt,
  // the SAME function every object samples before placement. Continuous land from
  // the interior hills all the way to the coast edge — no ocean, beach-to-water
  // blend, or submerged apron. The splat blends grass → dirt → sand → rock by
  // elevation + coast proximity, so the terrain reads as one natural surface.
  const grassGeo = useMemo(() => {
    const margin = 1.12; // slightly larger margin for smooth coast fade
    const W = halfW * 2 * margin, H = halfH * 2 * margin;
    // Adaptive segmentation for expanded island: higher resolution for smooth terrain
    const segX = 520, segZ = Math.max(90, Math.round(520 * H / W));
    const g = new THREE.PlaneGeometry(W, H, segX, segZ);
    g.rotateX(-Math.PI / 2);
    const p = g.attributes.position;
    const colors = new Float32Array(p.count * 3);
    // Splat palette — grass → dirt → sand → rock, blended per vertex by coast
    // proximity, elevation and local coastline curvature (no hard mesh borders).
    // Colors sourced from the active variant theme.
    const grassLite = new THREE.Color(theme.grassTop);
    const grassDeep = new THREE.Color(theme.grassEdge);
    const dirt = new THREE.Color(theme.dirt);
    const sand = new THREE.Color(theme.sand);
    const grassDry = new THREE.Color(theme.grassTop).offsetHSL(0.05, 0.1, 0.15); // slightly lighter/warmer
    const rock = new THREE.Color(theme.rock);
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      
      // Organic coast transition: instead of harsh clip, fade to cliff face
      if (!isInsideIsland(x, z, halfW, halfH)) {
        const a = Math.atan2(z / halfH, x / halfW);
        const rv = Math.hypot(x / halfW, z / halfH);
        const coastN = coastRadiusAt(a);
        // Smooth fade beyond coastline (0→1 over distance)
        const fadeDist = THREE.MathUtils.clamp((rv - coastN) / 0.15, 0, 1);
        if (fadeDist >= 1) {
          // Well outside: drop down gradually to avoid visible spikes
          const dropOff = THREE.MathUtils.clamp((rv - coastN - 0.15) * 3, 0, 2);
          p.setY(i, -dropOff);
          // Fade color to match cliff tone
          const cliffC = new THREE.Color((theme as any).cliff || theme.dirt);
          colors[i * 3] = cliffC.r; colors[i * 3 + 1] = cliffC.g; colors[i * 3 + 2] = cliffC.b;
        } else {
          // At/near coast: blend to sand/cliff color, slight elevation drop
          const t = fadeDist * fadeDist * (3 - 2 * fadeDist); // smoothstep
          const elevDrop = t * 0.3;
          p.setY(i, terrainHeightAt(x, z) - elevDrop);
          const cliffC = new THREE.Color((theme as any).cliff || theme.dirt);
          const sandC = new THREE.Color(theme.sand);
          c.copy(sandC).lerp(cliffC, t);
          colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
        }
        continue;
      }
      
      const a = Math.atan2(z / halfH, x / halfW);
      const rv = Math.hypot(x / halfW, z / halfH);
      const coastN = coastRadiusAt(a);
      // Continuous land: terrainHeightAt provides the height everywhere.
      // Beyond the coast edge the ground simply drops away (cliff edge effect).
      const elev = terrainHeightAt(x, z);
      p.setY(i, elev);
      // Coast proximity drives sand/dirt transition at the edges.
      const dnorm = THREE.MathUtils.clamp((coastN - rv) / (coastN * 0.16), 0, 1);
      const beachT = dnorm * dnorm * (3 - 2 * dnorm);
      // Local coastline curvature → concave coves widen the sand, convex headlands shrink it.
      const da = 0.07;
      const curv = coastN - 0.5 * (coastRadiusAt(a - da) + coastRadiusAt(a + da));
      const cove = THREE.MathUtils.clamp(0.5 + curv * 6, 0, 1);
      const sandCover = THREE.MathUtils.clamp(beachT * (0.62 + 0.5 * cove) + (1 - cove) * beachT * 0.1, 0, 1);
      const sandUnits = coastN * 0.16;
      const distUnits = (coastN - rv) * ((halfW + halfH) / 2);
      const dirtCover = THREE.MathUtils.clamp((sandUnits * (0.5 + 0.3 * cove) + 0.55 - distUnits) / 1.1, 0, 1);
      const rockFactor = THREE.MathUtils.clamp(Math.max(0, elev - 0.9) / 1.1, 0, 1) * (1 - beachT * 0.75);
      const grassT = THREE.MathUtils.clamp(Math.max(0, elev) * 0.3 + (1 - beachT) * 0.55, 0, 1);
      c.copy(grassLite).lerp(grassDeep, THREE.MathUtils.clamp(grassT * 0.9 + rv * 0.18, 0, 1));
      // Hand-laid mottling: patchy low-frequency noise tints sun-warmed rises dry
      // and hollows deeper green, so the meadow never reads as one flat fill.
      const mott = 0.5 + 0.5 * Math.sin(x * 0.55 + z * 0.35) * Math.sin(x * 0.21 - z * 0.62);
      c.lerp(grassDry, mott * 0.22 * grassT * (1 - sandCover));
      c.lerp(grassDeep, (1 - mott) * 0.16 * (1 - grassT));
      c.lerp(dirt, dirtCover * 0.72 * (1 - sandCover));
      c.lerp(sand, sandCover);
      c.lerp(rock, rockFactor * 0.85);
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }, [halfW, halfH, I.grassTop, I.grassEdge, I.sand, I.rock, variant, theme]);

  // Vertex-coloured standard material for the land surface.
  const grassMat = useMemo(
    () => new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 }),
    []
  );

  /** Tapered floating-island underside — watertight extruded geometry with a
   *  closed bottom cap. The top ring matches the organic coastline exactly at
   *  the actual terrain height, the sides taper inward to a narrower base, and
   *  the bottom face seals completely so no hollow interior is visible. Built
   *  using Three.js ExtrudeGeometry with a Shape that shrinks toward depth.
   *  Organic noise on the bottom face and mid-height bulge prevent the mathemati-
   *  cal extruded look; soil→rock color gradient via vertex colors. */
  const underGeo = useMemo(() => {
    const MIN_UNDERSE = 3.2;               // total depth from terrain surface (slightly deeper for larger island)
    const SHRINK_BOTTOM = 0.30;            // bottom ring scale (30% of top)
    const SEG_UNDER = 260;                 // segments for clean smooth sides on expanded island
    const BULGE_STRENGTH = 0.10;           // mid-height outward bulge
    
    // Build the shrinking profile as a custom BufferGeometry
    const positions: number[] = [];
    const colorsArr: number[] = [];
    const indices: number[] = [];
    
    // Color palette from theme
    const soilTop = new THREE.Color(theme.soilTop);
    const soilMid = new THREE.Color(theme.soilMid);
    const soilBot = new THREE.Color(theme.soilBot);
    const rockLight = new THREE.Color(theme.rockLight);
    const rockDark = new THREE.Color(theme.rockDark);
    
    const colorAtY = (y: number, angle: number): THREE.Color => {
      const t = THREE.MathUtils.clamp(-y / MIN_UNDERSE, 0, 1);
      let c: THREE.Color;
      if (t < 0.33) c = soilTop.clone().lerp(soilMid, t / 0.33);
      else if (t < 0.66) c = soilMid.clone().lerp(soilBot, (t - 0.33) / 0.33);
      else c = soilBot.clone().lerp(rockDark, (t - 0.66) / 0.34);
      // Rock veining
      const rockNoise = 0.5 + 0.5 * Math.sin(angle * 7 + 2.1);
      c.lerp(rockLight, rockNoise * 0.2);
      return c;
    };
    
    // Generate three rings: top (at terrain height), mid (bulged), bottom (shrunk)
    type Ring = { x: number; y: number; z: number }[];
    const topRing: Ring = [];
    const midRing: Ring = [];
    const bottomRing: Ring = [];
    
    for (let i = 0; i < SEG_UNDER; i++) {
      const a = (i / SEG_UNDER) * Math.PI * 2;
      const n = coastRadiusAt(a);
      
      // Top: exact terrain height at coastline
      const tx = Math.cos(a) * halfW * n;
      const tz = Math.sin(a) * halfH * n;
      const ty = terrainHeightAt(tx, tz) - 0.03; // slightly below grass to avoid z-fight
      topRing.push({ x: tx, y: ty, z: tz });
      
      // Bottom: scaled inward + organic jitter
      const shrink = SHRINK_BOTTOM + 0.02 * Math.sin(a * 5);
      const bx = Math.cos(a) * halfW * n * shrink + 0.1 * Math.sin(a * 3 + 1.2);
      const bz = Math.sin(a) * halfH * n * shrink + 0.1 * Math.cos(a * 4 + 0.7);
      const by = -MIN_UNDERSE;
      bottomRing.push({ x: bx, y: by, z: bz });
      
      // Mid: interpolated with outward bulge
      const my = (ty + by) * 0.5;
      const bulge = 1 + BULGE_STRENGTH * Math.sin(a * 3 + 0.5);
      const mx = (tx + bx) * 0.5 * bulge;
      const mz = (tz + bz) * 0.5 * bulge;
      midRing.push({ x: mx, y: my, z: mz });
    }
    
    // Helper: push a triangle with colors
    const addTri = (v0: {x:number,y:number,z:number}, v1: {x:number,y:number,z:number}, v2: {x:number,y:number,z:number}, 
                    a0: number, a1: number, a2: number) => {
      const idx = positions.length / 3;
      positions.push(v0.x, v0.y, v0.z, v1.x, v1.y, v1.z, v2.x, v2.y, v2.z);
      const c0 = colorAtY(v0.y, a0), c1 = colorAtY(v1.y, a1), c2 = colorAtY(v2.y, a2);
      colorsArr.push(c0.r, c0.g, c0.b, c1.r, c1.g, c1.b, c2.r, c2.g, c2.b);
      indices.push(idx, idx + 1, idx + 2);
    };
    
    // SIDE WALLS: two bands (top→mid, mid→bottom)
    for (let i = 0; i < SEG_UNDER; i++) {
      const ni = (i + 1) % SEG_UNDER;
      const a0 = (i / SEG_UNDER) * Math.PI * 2;
      const a1 = (ni / SEG_UNDER) * Math.PI * 2;
      
      const t0 = topRing[i], t1 = topRing[ni];
      const m0 = midRing[i], m1 = midRing[ni];
      const b0 = bottomRing[i], b1 = bottomRing[ni];
      
      // Top band: t0→t1→m0 and t1→m1→m0
      addTri(t0, t1, m0, a0, a1, a0);
      addTri(t1, m1, m0, a1, a1, a0);
      
      // Bottom band: m0→m1→b0 and m1→b1→b0
      addTri(m0, m1, b0, a0, a1, a0);
      addTri(m1, b1, b0, a1, a1, a0);
    }
    
    // BOTTOM CAP: center point + fan triangles
    const centerIdx = positions.length / 3;
    positions.push(0, -MIN_UNDERSE, 0);
    const cc = colorAtY(-MIN_UNDERSE, 0);
    colorsArr.push(cc.r, cc.g, cc.b);
    
    for (let i = 0; i < SEG_UNDER; i++) {
      const ni = (i + 1) % SEG_UNDER;
      const a0 = (i / SEG_UNDER) * Math.PI * 2;
      const a1 = (ni / SEG_UNDER) * Math.PI * 2;
      const b0 = bottomRing[i];
      const b1 = bottomRing[ni];
      
      const idx = positions.length / 3;
      positions.push(b0.x, b0.y, b0.z, b1.x, b1.y, b1.z);
      const cb0 = colorAtY(b0.y, a0);
      const cb1 = colorAtY(b1.y, a1);
      colorsArr.push(cb0.r, cb0.g, cb0.b, cb1.r, cb1.g, cb1.b);
      
      // Triangle: center → b0 → b1 (order matters for face direction)
      indices.push(centerIdx, idx, idx + 1);
    }
    
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colorsArr, 3));
    g.setIndex(indices);
    g.computeVertexNormals();
    return g;
  }, [halfW, halfH, variant, theme]);

  // Lighthouse lamp — world position + beam geometry. The Lighthouse spins its
  // cone with clock*beaconSpeed; this derives the SAME deterministic yaw, so the
  // glow the landmarks render stays locked to the visible cone, no wiring.
  const beam = useMemo(() => {
    const lh = ART.landmarks.lighthouse;
    const gy = terrainHeightAt(lh.pos[0], lh.pos[1]);
    return {
      origin: new THREE.Vector3(lh.pos[0], gy + lh.height + 0.95, lh.pos[1]),
      dir: new THREE.Vector3(1, 0, 0),
      tilt: lh.beamTilt,
      speed: lh.beaconSpeed,
      color: new THREE.Color(lh.lamp),
    };
  }, []);

  return (
    <group position={position} scale={scale}>
      {/* Land surface — the single heightfield displaced by terrainHeightAt
       *  (hills, plateau, pond, rolling grass). Everything stands on this. */}
      <mesh geometry={grassGeo} material={grassMat} position={[0, 0, 0]} receiveShadow castShadow />

      {/* Tapered floating-island base — organic rock/soil underside that narrows
       *  toward the bottom, with natural variation in thickness, subtle bulges,
       *  and soil-to-rock color gradient. No flat walls or rectangular edges. */}
      <mesh geometry={underGeo} material={new THREE.MeshStandardMaterial({ 
        vertexColors: true, 
        roughness: 0.95, 
        metalness: 0,
        side: THREE.DoubleSide  // ensure both front/back faces visible
      })} position={[0, 0, 0]} receiveShadow />
    </group>
  );
}
