import { ART } from "@/lib/world3d";

/**
 * 3D-only zone scatter. Turns the hand-authored ART.zones anchors into concrete
 * per-instance placements. Macro composition is handcrafted (zone centers are
 * placed by hand in ART); this only fills each zone organically so clusters read
 * as natural, never as a visible grid. Deterministic (seeded) so the layout is
 * stable across renders/sessions and matches nothing to the 2D CSS renderer —
 * generateDecorations() in lib/world.ts is left untouched (it's shared with 2D).
 *
 * All output is scene-space [x,z] with a per-item scale + y-rotation. Y placement
 * (sitting on terrain) is the component's job; this is pure XZ layout.
 */

export type Placed = { x: number; z: number; scale: number; rot: number };
export type Flower = Placed & { color: string };

/** Small deterministic PRNG (mirrors seededRandom in lib/world.ts). */
function rng(seed: number) {
  let v = seed % 2147483647;
  if (v <= 0) v += 2147483646;
  return () => {
    v = (v * 48271) % 2147483647;
    return (v - 1) / 2147483646;
  };
}

const CLEAR = ART.zones.clearRadius;
function inClearZone(x: number, z: number): boolean {
  return Math.hypot(x, z) < CLEAR;
}

/**
 * Sample a point inside a disc, biased toward the rim (edgeBias > 1) or center
 * (edgeBias < 1). Uses two random angles/radii so points cluster instead of
 * forming a ring — organic clumping, not a uniform annulus.
 */
function discPoint(r: () => number, cx: number, cz: number, radius: number, edgeBias: number): { x: number; z: number } {
  const ang = r() * Math.PI * 2;
  // Blend two radii samples for a soft, clumpy distribution.
  const rr = Math.pow((r() + r()) / 2, edgeBias) * radius;
  return { x: cx + Math.cos(ang) * rr, z: cz + Math.sin(ang) * rr };
}

/** Build every species' instance list once. Called from a useMemo in decor.tsx. */
export function buildScatter() {
  const Z = ART.zones;
  const trees: Placed[] = [];
  const bushes: Placed[] = [];
  const flowers: Flower[] = [];
  const pebbles: Placed[] = [];
  const reeds: Placed[] = [];
  const lilypads: Placed[] = [];
  const pathStones: Placed[] = [];
  const crystals: Placed[] = [];
  const grassClumps: Placed[] = [];

  const push = (arr: Placed[], p: { x: number; z: number }, scale: number, rot: number) => {
    if (inClearZone(p.x, p.z)) return; // never intrude on the open hub area
    arr.push({ x: p.x, z: p.z, scale, rot });
  };

  // Forests — dense trees, edge-biased so trunks ring the hill, with a few bushes.
  Z.forests.forEach((f, fi) => {
    const r = rng(101 + fi * 17);
    for (let i = 0; i < f.trees; i++) {
      const p = discPoint(r, f.center[0], f.center[1], f.radius, f.edgeBias);
      push(trees, p, 0.85 + r() * 0.7, r() * Math.PI * 2);
    }
    for (let i = 0; i < f.bushes; i++) {
      const p = discPoint(r, f.center[0], f.center[1], f.radius, f.edgeBias);
      push(bushes, p, 0.7 + r() * 0.5, r() * Math.PI * 2);
    }
  });

  // Meadows — dense low flowers, occasional bush.
  Z.meadows.forEach((m, mi) => {
    const r = rng(211 + mi * 23);
    for (let i = 0; i < m.flowers; i++) {
      const p = discPoint(r, m.center[0], m.center[1], m.radius, m.edgeBias);
      if (inClearZone(p.x, p.z)) continue;
      const color = Z.flowerColors[Math.floor(r() * Z.flowerColors.length)];
      flowers.push({ x: p.x, z: p.z, scale: 0.7 + r() * 0.6, rot: r() * Math.PI * 2, color });
    }
    for (let i = 0; i < m.bushes; i++) {
      const p = discPoint(r, m.center[0], m.center[1], m.radius, m.edgeBias);
      push(bushes, p, 0.7 + r() * 0.4, r() * Math.PI * 2);
    }
  });

  // Rocky sections — pebbles hugging the rock formations.
  Z.rocky.forEach((rk, ri) => {
    const r = rng(307 + ri * 29);
    for (let i = 0; i < rk.pebbles; i++) {
      const p = discPoint(r, rk.center[0], rk.center[1], rk.radius, rk.edgeBias);
      push(pebbles, p, 0.5 + r() * 0.8, r() * Math.PI * 2);
    }
  });

  // Pond surroundings — reeds + bushes on the rim, lily pads on the water.
  Z.pondsides.forEach((ps, pi) => {
    const r = rng(401 + pi * 31);
    for (let i = 0; i < ps.reeds; i++) {
      // Ring the rim: sample close to radius.
      const ang = r() * Math.PI * 2;
      const rr = ps.radius * (0.85 + r() * 0.25);
      push(reeds, { x: ps.center[0] + Math.cos(ang) * rr, z: ps.center[1] + Math.sin(ang) * rr }, 0.7 + r() * 0.6, r() * Math.PI * 2);
    }
    for (let i = 0; i < ps.bushes; i++) {
      const ang = r() * Math.PI * 2;
      const rr = ps.radius * (0.95 + r() * 0.2);
      push(bushes, { x: ps.center[0] + Math.cos(ang) * rr, z: ps.center[1] + Math.sin(ang) * rr }, 0.6 + r() * 0.4, r() * Math.PI * 2);
    }
    for (let i = 0; i < ps.lilypads; i++) {
      const ang = r() * Math.PI * 2;
      const rr = r() * ps.waterRadius * 0.8;
      lilypads.push({ x: ps.center[0] + Math.cos(ang) * rr, z: ps.center[1] + Math.sin(ang) * rr, scale: 0.6 + r() * 0.5, rot: r() * Math.PI * 2 });
    }
  });

  // Decorative stepping-stone paths — lerp from→to with slight perpendicular jitter.
  Z.paths.forEach((pa, pai) => {
    const r = rng(503 + pai * 37);
    const dx = pa.to[0] - pa.from[0];
    const dz = pa.to[1] - pa.from[1];
    const len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len, nz = dx / len; // unit perpendicular
    for (let i = 0; i < pa.stones; i++) {
      const t = i / (pa.stones - 1);
      const j = (r() - 0.5) * 2 * pa.jitter;
      const x = pa.from[0] + dx * t + nx * j;
      const z = pa.from[1] + dz * t + nz * j;
      push(pathStones, { x, z }, 0.8 + r() * 0.4, r() * Math.PI * 2);
    }
  });

  // Accent crystals — placed in the rocky zones for glint.
  {
    const r = rng(601);
    for (let i = 0; i < Z.crystals; i++) {
      const rk = Z.rocky[i % Z.rocky.length];
      const p = discPoint(r, rk.center[0], rk.center[1], rk.radius * 0.9, 0.8);
      push(crystals, p, 0.8 + r() * 0.6, r() * Math.PI * 2);
    }
  }

  // Inland grass tuft clusters — scattered within each clump disc (edge-biased so
  // tufts cluster, not a uniform sheet), skipping the open hub zone.
  Z.grassClumps.forEach((gc, gi) => {
    const r = rng(701 + gi * 19);
    for (let i = 0; i < gc.tufts; i++) {
      const p = discPoint(r, gc.center[0], gc.center[1], gc.radius, 1.1);
      push(grassClumps, p, 0.7 + r() * 0.6, r() * Math.PI * 2);
    }
  });

  return { trees, bushes, flowers, pebbles, reeds, lilypads, pathStones, crystals, grassClumps };
}
