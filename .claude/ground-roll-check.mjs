// Self-check for the non-trivial pure math in lib/world3d.ts:
// coastRadiusAt() + groundRoll() (with hill/pond/coast fades) + the grass-lid
// undulation displacement. Faithful copy of the formulas and ART values — fails
// loudly if the invariants break. Run: node .claude/ground-roll-check.mjs
const clamp = (v, lo, hi) => Math.max(lo, Math.min(v, hi));
const g = { amp: 0.34, freq: 0.2, clear: 7.5, ramp: 3.0 };
const halfW = (40 * 1.7) / 2; // PLATFORM_W * overhang
const halfH = (30 * 1.7) / 2;

// Coast feature knobs (mirrors ART.island.coast).
const C = { detail: 0.05, asym: 0.10, peninsula: 0.16, cove: 0.20, promontory: 0.18, beachLobe: 0.06,
  aPeninsula: 0.0, aCove: -Math.PI / 2, aPromontory: 2.4, aBeach: Math.PI / 2,
  wPeninsula: 0.55, wCove: 0.5, wPromontory: 0.42, wBeach: 0.75 };
const coastWobble = 0.22;
function coastBump(a, center, width) {
  let d = a - center; d = Math.atan2(Math.sin(d), Math.cos(d));
  const ad = Math.abs(d); if (ad >= width) return 0;
  return Math.cos((ad / width) * (Math.PI / 2));
}
function coastRadiusAt(a) {
  let n = 1;
  n += coastWobble * (Math.sin(a * 3 + 0.6) * 0.5 + Math.sin(a * 5 + 2.1) * 0.3 + Math.sin(a * 2 + 4.2) * 0.2);
  n += coastWobble * C.detail * Math.sin(a * 11 + 1.3);
  n += C.asym * Math.sin(a + 0.3);
  n += C.peninsula * coastBump(a, C.aPeninsula, C.wPeninsula);
  n -= C.cove * coastBump(a, C.aCove, C.wCove);
  n += C.promontory * coastBump(a, C.aPromontory, C.wPromontory);
  n += C.beachLobe * coastBump(a, C.aBeach, C.wBeach);
  return n;
}

// Terrain forms (mirrors ART.terrain hills + ponds).
const hills = [
  { pos: [-11, -8], radius: 6.5, height: 2.6 },
  { pos: [8, -10], radius: 5.0, height: 2.0 },
  { pos: [-14.5, 6], radius: 3.2, height: 1.1 },
  { pos: [11, -1], radius: 3.6, height: 1.5 },
  { pos: [-5, 12], radius: 3.0, height: 1.2 },
];
const ponds = [{ pos: [6, 9], radius: 3.2 }];

function groundRoll(x, z) {
  const d = Math.hypot(x, z);
  if (d <= g.clear) return 0;
  const n = Math.sin(x * g.freq + 1.7) * 0.6
          + Math.sin(z * g.freq * 1.3 + 0.4) * 0.4
          + Math.sin((x + z) * g.freq * 0.7 + 2.3) * 0.3
          + Math.sin(x * g.freq * 2.7 + 5.1) * 0.15
          + Math.sin(z * g.freq * 1.9 + 3.3) * 0.12;
  const r = clamp((d - g.clear) / g.ramp, 0, 1);
  const w = r * r * (3 - 2 * r);
  let hillFade = 1;
  for (const h of hills) {
    const hr = Math.hypot(x - h.pos[0], z - h.pos[1]);
    if (hr < h.radius * 1.2) { const t = clamp(hr / (h.radius * 1.2), 0, 1); if (t < hillFade) hillFade = t; }
  }
  let pondFade = 1;
  for (const p of ponds) {
    const pr = Math.hypot(x - p.pos[0], z - p.pos[1]);
    if (pr < p.radius * 1.4) { const t = clamp(pr / (p.radius * 1.4), 0, 1); if (t < pondFade) pondFade = t; }
  }
  const a = Math.atan2(z / halfH, x / halfW);
  const rho = Math.hypot(x / halfW, z / halfH);
  const coastR = coastRadiusAt(a);
  const coastFade = clamp((coastR - rho) / 0.22, 0, 1);
  return (n / 1.57) * g.amp * w * hillFade * pondFade * coastFade;
}

// Grass-lid top displacement: weight eases 0→1 from slab base (localY=0) to top
// (localY=grassDepth=0.55), then Y += groundRoll(worldX, worldZ) * weightEased.
const GRASS_DEPTH = 0.55;
function grassTopY(localX, localZ, localY) {
  const w = clamp(localY / GRASS_DEPTH, 0, 1);
  const we = w * w * (3 - 2 * w);
  return localY + groundRoll(localX * 0.97, localZ * 0.97) * we;
}

let fails = 0;
const check = (cond, msg) => { if (!cond) { fails++; console.error("FAIL:", msg); } else console.log("ok  :", msg); };

// 1. Clear zone is perfectly flat (y=0 contract for hubs/raycast).
check(groundRoll(0, 0) === 0, "groundRoll(0,0) === 0 (clear center)");
check(groundRoll(3, 3) === 0, "groundRoll(3,3) === 0 (inside clear, dist 4.24)");
check(groundRoll(7, 0) === 0, "groundRoll(7,0) === 0 (just inside clear edge)");

// 2. Ramps up past the clear edge (not a hard step).
const justPast = groundRoll(9, 0);
check(Math.abs(justPast) > 0 && Math.abs(justPast) < g.amp, `groundRoll(9,0) ramps (got ${justPast.toFixed(4)})`);

// 3. Bounded by ±amp once fully ramped (fades only shrink magnitude).
const full = groundRoll(20, 20);
check(Math.abs(full) <= g.amp + 1e-9, `groundRoll(20,20) within ±amp (got ${full.toFixed(4)})`);

// 4. Grass top undulates outside the clear zone but stays flat inside it.
check(grassTopY(0, 0, GRASS_DEPTH) === GRASS_DEPTH, "grass top flat at center (0.55)");
const peripheryTop = grassTopY(20, 20, GRASS_DEPTH);
check(peripheryTop !== GRASS_DEPTH, `grass top undulates in periphery (got ${peripheryTop.toFixed(4)})`);
check(grassTopY(20, 20, 0) === 0, "grass slab base anchored (weight 0 → no displacement)");

// 5. Hill fade: groundRoll → 0 at a hill centre (grass never pokes through the dome).
check(Math.abs(groundRoll(-11, -8)) < 1e-9, "groundRoll flat at hero hill centre (-11,-8)");
check(Math.abs(groundRoll(11, -1)) < 1e-9, "groundRoll flat at right-side hill centre (11,-1)");

// 6. Pond fade: groundRoll → 0 at the pond (rim shows, no hummock through the water).
check(Math.abs(groundRoll(6, 9)) < 1e-9, "groundRoll flat at pond centre (6,9)");

// 7. Coast fade: groundRoll → 0 AT the coastline (grass meets sand flat, no lip
//    into water) and is undulating inland past the fade band.
const aCoast = Math.PI / 2;
const cr = coastRadiusAt(aCoast);
const coastX = 0, coastZ = halfH * cr; // exactly on the +z shore
check(Math.abs(groundRoll(coastX, coastZ)) < 1e-9, `groundRoll flat at the +z coast (got ${groundRoll(coastX, coastZ).toFixed(6)})`);

// 8. Coastline is asymmetric + irregular: the radius differs across sides and is
//    not a constant ellipse (no side mirrors another).
const radii = [0, Math.PI / 2, Math.PI, -Math.PI / 2, 2.4].map(coastRadiusAt);
const allSame = radii.every((r) => Math.abs(r - radii[0]) < 1e-6);
check(!allSame, "coast radius varies by angle (not a circle)");
// Cove (-z) is carved IN (smaller than the +x peninsula).
check(coastRadiusAt(-Math.PI / 2) < coastRadiusAt(0), "sandy cove (-z) is concave vs +x peninsula");
// No mirror symmetry: +x and -x differ.
check(Math.abs(coastRadiusAt(0) - coastRadiusAt(Math.PI)) > 1e-3, "coast is not mirror-symmetric (+x ≠ -x)");

// 9. terrainHeightAt fold: max(hills, islands, groundRoll) — a tree on the grass
//    periphery follows the bulged grass, a tree on a hill uses the hill height.
function terrainHeightAt(x, z) { let y = -Infinity; for (const h of hills) { const r = Math.hypot(x - h.pos[0], z - h.pos[1]); if (r < h.radius) { const n = r / h.radius; y = Math.max(y, h.height * Math.sqrt(Math.max(0, 1 - n * n))); } } return Math.max(y, groundRoll(x, z)); }
check(terrainHeightAt(0, 0) === 0, "terrainHeightAt(0,0) === 0 (house contract)");
check(Math.abs(terrainHeightAt(-11, -8) - 2.6) < 1e-9, "terrainHeightAt at hero hill centre = hill height (2.6)");
check(terrainHeightAt(20, 20) === groundRoll(20, 20), "periphery decor follows the bulged grass");
// Dip case (open grass, no hill): the surface dips below 0 and decor follows it
// down (the -Infinity sentinel means terrainHeightAt never floors at 0).
check(groundRoll(20, 20) < 0 && terrainHeightAt(20, 20) === groundRoll(20, 20), "decor follows a dip (negative groundRoll, not floored at 0)");
check(Math.max(2.6, groundRoll(20, 20)) === 2.6, "hill height dominates the grass bulge");

if (fails) { console.error(`\n${fails} CHECK(S) FAILED`); process.exit(1); }
console.log("\nAll coast + groundRoll + grass-undulation invariants hold.");
