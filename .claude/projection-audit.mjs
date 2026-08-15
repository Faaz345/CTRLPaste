// Projection audit — imports the REAL terrain source of truth (lib/world3d.ts)
// instead of duplicating it, so it can never drift out of sync. It re-checks the
// same placement math the components run (coast anchors via coastPointAt, fixed
// float heights for craft, terrain-sampled bases everywhere else) and reports:
//   • anything placed in the wrong medium (land prop in the sea / craft on land),
//   • any fixed-Y craft below sea level,
//   • dock geometry violations (deck underwater, sea end not over water),
//   • pond water-surface violations (water floating above ground at the rim).
// Run: node --experimental-strip-types --import ./alias-loader.mjs .claude/projection-audit.mjs
import {
  ART,
  SEA_LEVEL,
  SHORE_DOCK,
  POND_WATER_Y,
  PLATFORM_W,
  PLATFORM_D,
  coastRadiusAt,
  coastPointAt,
  terrainHeightAt,
} from "../lib/world3d.ts";

const halfW = PLATFORM_W * ART.island.overhang * 0.5;
const halfH = PLATFORM_D * ART.island.overhang * 0.5;

/** True when (x,z) is OUTSIDE the coastline (open water). */
function isWater(x, z) {
  const a = Math.atan2(z / halfH, x / halfW);
  return Math.hypot(x / halfW, z / halfH) > coastRadiusAt(a);
}

const issues = [];
const waterCheck = (label, x, z) => {
  if (!isWater(x, z)) issues.push(`${label} at (${x.toFixed(1)},${z.toFixed(1)}): INSIDE the coastline — on land`);
};
const landCheck = (label, x, z) => {
  if (isWater(x, z)) issues.push(`${label} at (${x.toFixed(1)},${z.toFixed(1)}): OUTSIDE the coastline — in the sea`);
};
const aboveSea = (label, y) => {
  if (y < SEA_LEVEL - 0.01) issues.push(`${label}: y=${y.toFixed(3)} BELOW SEA (${SEA_LEVEL})`);
};

// --- Fixed-Y craft must stay above sea level (values mirror decor.tsx) ---
ART.boats.craft.forEach((c, i) => aboveSea(`boat#${i} hull`, -0.8));
ART.story.rowboats.forEach((_, i) => aboveSea(`rowboat#${i} hull`, -0.8));
ART.story.buoys.forEach((_, i) => aboveSea(`buoy#${i}`, -0.78));

// --- Coast anchors resolve into the right medium ---
ART.boats.craft.forEach((c, i) => {
  const p = coastPointAt(c.a, c.f);
  waterCheck(`boat#${i}`, p.x, p.z);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2; // drift orbit extremes
    waterCheck(`boat#${i}-orbit`, p.x + Math.cos(a) * c.radius, p.z + Math.sin(a) * c.radius);
  }
});
ART.story.rowboats.forEach((r, i) => { const p = coastPointAt(r.a, r.f); waterCheck(`rowboat#${i}`, p.x, p.z); });
ART.story.buoys.forEach((b, i) => { const p = coastPointAt(b.a, b.f); waterCheck(`buoy#${i}`, p.x, p.z); });
ART.island.islets.forEach((r, i) => { const p = coastPointAt(r.a, r.f); waterCheck(`islet#${i}`, p.x, p.z); });
ART.life.birds.craft.forEach((c, i) => { const p = coastPointAt(c.a, c.f); waterCheck(`gull#${i}-centre`, p.x, p.z); });

// --- Shore/dock villager anchors ---
for (const v of ART.villagers.list) {
  if (!("anchor" in v)) {
    landCheck(`villager.${v.activity}`, v.pos[0], v.pos[1]);
    continue;
  }
  const p = coastPointAt(v.anchor.a, v.anchor.f);
  if (v.activity === "fish") continue; // stands on the dock deck, not the ground
  landCheck(`villager.${v.activity}`, p.x, p.z);
  const gy = terrainHeightAt(p.x, p.z);
  aboveSea(`villager.${v.activity} ground`, gy);
}

// --- Landmarks sit on land, above sea level ---
for (const [name, lm] of Object.entries(ART.landmarks)) {
  landCheck(`landmark.${name}`, lm.pos[0], lm.pos[1]);
  aboveSea(`landmark.${name} ground`, terrainHeightAt(lm.pos[0], lm.pos[1]));
}

// --- Zone centers (forests, meadows, rocky, pondsides, ponds) on land ---
ART.zones.forests.forEach((f, i) => landCheck(`forest#${i}`, f.center[0], f.center[1]));
ART.zones.meadows.forEach((m, i) => landCheck(`meadow#${i}`, m.center[0], m.center[1]));
ART.zones.rocky?.forEach((r, i) => landCheck(`rocky#${i}`, r.center[0], r.center[1]));
ART.zones.pondsides.forEach((p, i) => landCheck(`pondside#${i}`, p.center[0], p.center[1]));
ART.terrain.ponds.forEach((p, i) => landCheck(`pond#${i}`, p.pos[0], p.pos[1]));
landCheck("hub-house", 0, 0);

// --- Path waypoints stay on land; non-bridge paths never dip below sea level ---
ART.paths.segments.forEach((seg, i) => {
  for (const [x, z] of seg.via) {
    landCheck(`path#${i}(${seg.type}) via`, x, z);
    if (seg.type !== "bridge") aboveSea(`path#${i}(${seg.type}) via ground`, terrainHeightAt(x, z));
  }
});

// --- Dock geometry (mirrors villagers.tsx module constants) ---
const dockLand = coastPointAt(SHORE_DOCK.a, SHORE_DOCK.landF);
const dockSea = coastPointAt(SHORE_DOCK.a, SHORE_DOCK.seaF);
const deckY = terrainHeightAt(dockLand.x, dockLand.z) + SHORE_DOCK.deckRise;
landCheck("dock.landEnd", dockLand.x, dockLand.z);
waterCheck("dock.seaEnd", dockSea.x, dockSea.z);
aboveSea("dock.deck", deckY);
if (deckY < SEA_LEVEL + 0.3) issues.push(`dock.deck barely above sea: ${deckY.toFixed(3)}`);
if (!(terrainHeightAt(dockSea.x, dockSea.z) < SEA_LEVEL)) {
  issues.push(`dock.seaEnd ground ${terrainHeightAt(dockSea.x, dockSea.z).toFixed(3)} not below sea — posts would stand on land`);
}

// --- Pond water surface: covers the basin, edge hidden under terrain ---
for (const p of ART.terrain.ponds) {
  const floor = terrainHeightAt(p.pos[0], p.pos[1]);
  if (!(floor < POND_WATER_Y)) issues.push(`pond(${p.pos}) floor ${floor.toFixed(3)} NOT below water ${POND_WATER_Y}`);
  // Water disc radius matches terrain.tsx (radius * 1.05): the terrain at the
  // rim must be at/above the water level so the disc edge never floats visibly.
  const edgeY = terrainHeightAt(p.pos[0] + p.radius * 1.05, p.pos[1]);
  if (edgeY < POND_WATER_Y - 0.02) {
    issues.push(`pond(${p.pos}) rim ${edgeY.toFixed(3)} below water ${POND_WATER_Y} — floating disc edge`);
  }
}

if (!issues.length) {
  console.log("Projection audit: no placement / sinking / water-level issues found.");
  process.exit(0);
}
console.log(`Projection audit: ${issues.length} issue(s)\n${issues.join("\n")}`);
process.exit(1);
