import { ART, worldToScene, sceneToWorld, PLATFORM_W, PLATFORM_D } from "@/lib/world3d";
import { WORLD_WIDTH, WORLD_HEIGHT, type WorldPoint } from "@/lib/world";
import { buildScatter, type Placed, type Flower } from "@/lib/world3d-scatter";

/**
 * SHARED WORLD COMPOSITION — the single source of truth for all scenery, read by
 * BOTH renderers so their layouts can never diverge:
 *   - 3D (WebGL) consumes the scene-space arrays directly (unchanged).
 *   - 2D (CSS/DOM) consumes the world-unit arrays (same data, mapped back to the
 *     0..WORLD_WIDTH × 0..WORLD_HEIGHT coordinate space hubs already live in).
 *
 * Scenery is authored in ART (scene-space anchors) and expanded by buildScatter().
 * Here we expose a world-unit VIEW of the exact same placements via sceneToWorld(),
 * so a tree/landmark sits at the same spot relative to hubs in either mode. Nothing
 * here touches networking, hub data, WORLD_WIDTH/HEIGHT, or the camera contract.
 */

export type { Placed, Flower };

/** Scene [x,z] → world {x,y}. Wrapper so callers don't import from two modules. */
export function sceneToWorldPoint(x: number, z: number): WorldPoint {
  return sceneToWorld(x, z);
}

/** Scene-space scatter (3D). Deterministic; built once. */
export function composition() {
  return buildScatter();
}

export type WorldPlaced = { world: WorldPoint; scale: number; rot: number; color?: string };

/** Map a scene-space Placed[] to world-unit points for the 2D renderer. */
function toWorld(items: (Placed | Flower)[]): WorldPlaced[] {
  return items.map((it) => ({
    world: sceneToWorld(it.x, it.z),
    scale: it.scale,
    rot: it.rot,
    color: "color" in it ? it.color : undefined,
  }));
}

/** World-unit view of every scatter species (2D renderer). Same placements as 3D. */
export function compositionWorld() {
  const s = buildScatter();
  return {
    trees: toWorld(s.trees),
    bushes: toWorld(s.bushes),
    flowers: toWorld(s.flowers),
    pebbles: toWorld(s.pebbles),
    reeds: toWorld(s.reeds),
    lilypads: toWorld(s.lilypads),
    pathStones: toWorld(s.pathStones),
    crystals: toWorld(s.crystals),
  };
}

export type LandmarkKind = "crystalSpire" | "windmill" | "lighthouse" | "stoneArch" | "standingStones";
export type LandmarkWorld = { kind: LandmarkKind; world: WorldPoint };

/** World-unit positions of the five landmarks (2D renderer). Same anchors as 3D. */
export function landmarksWorld(): LandmarkWorld[] {
  const L = ART.landmarks;
  return (Object.keys(L) as LandmarkKind[]).map((kind) => {
    const [x, z] = L[kind].pos;
    return { kind, world: sceneToWorld(x, z) };
  });
}

export type TerrainRegionKind = "hill" | "island" | "rock" | "pond";
export type TerrainRegionWorld = { kind: TerrainRegionKind; world: WorldPoint; radiusWorld: number; color?: string };

/** World-unit terrain regions (2D renderer draws these as soft color washes). Same
 *  anchors + footprints as the 3D terrain. Scene radius → world radius via 1/SCENE_SCALE. */
export function terrainWorld(): TerrainRegionWorld[] {
  const t = ART.terrain;
  const toWorldRadius = (r: number) => r * (WORLD_WIDTH / PLATFORM_W); // SCENE_SCALE inverse
  const out: TerrainRegionWorld[] = [];
  t.hills.forEach((h) => out.push({ kind: "hill", world: sceneToWorld(h.pos[0], h.pos[1]), radiusWorld: toWorldRadius(h.radius), color: h.color }));
  t.islands.forEach((s) => out.push({ kind: "island", world: sceneToWorld(s.pos[0], s.pos[1]), radiusWorld: toWorldRadius(s.radius), color: s.color }));
  t.rockFormations.forEach((r) => out.push({ kind: "rock", world: sceneToWorld(r.pos[0], r.pos[1]), radiusWorld: toWorldRadius(1.5 * r.scale) }));
  t.ponds.forEach((p) => out.push({ kind: "pond", world: sceneToWorld(p.pos[0], p.pos[1]), radiusWorld: toWorldRadius(p.radius) }));
  return out;
}

/** Kept for callers that want the raw dims. */
export { WORLD_WIDTH, WORLD_HEIGHT, PLATFORM_W, PLATFORM_D };
