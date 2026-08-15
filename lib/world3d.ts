import * as THREE from "three";
import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  ZOOM_MIN,
  ZOOM_MAX,
  cameraCenteredOn,
  type Camera,
  type WorldPoint,
} from "@/lib/world";
import type { HubTone } from "@/components/ctrlpaste/hub-building";

/**
 * Pure helpers for the WebGL diorama. Backend/logic untouched — this only maps
 * the existing world-unit coordinate system (0..4000 × 0..3000) and the parent's
 * {x,y,zoom} camera contract into a Three.js scene, plus shared palette/geometry.
 *
 * Scene convention: ground is the XZ plane (+Y up). World x → scene x, world y →
 * scene z, both scaled down and centered so the platform sits around the origin.
 */

/** World units → scene units. 4000×3000 world becomes a ~40×30 platform. */
export const SCENE_SCALE = 0.01;
export const PLATFORM_W = WORLD_WIDTH * SCENE_SCALE; // 40
export const PLATFORM_D = WORLD_HEIGHT * SCENE_SCALE; // 30
export const PLATFORM_THICKNESS = 3.2;

/** Map a world point to a scene ground position (y = height above platform top). */
export function worldToScene(x: number, y: number, height = 0): THREE.Vector3 {
  return new THREE.Vector3(
    (x - WORLD_WIDTH / 2) * SCENE_SCALE,
    height,
    (y - WORLD_HEIGHT / 2) * SCENE_SCALE,
  );
}

/** Scene ground position → world point (inverse of worldToScene, ignores y). */
export function sceneToWorld(x: number, z: number): WorldPoint {
  return {
    x: x / SCENE_SCALE + WORLD_WIDTH / 2,
    y: z / SCENE_SCALE + WORLD_HEIGHT / 2,
  };
}

/**
 * Camera bridge. The parent still owns Camera {x,y,zoom}; we translate that into
 * an orbit (a world target point + a camera distance) and back, so goToOwnHub,
 * handleZoom, and initial centering keep working through the same setCamera path.
 */
export const ORBIT_BASE_DISTANCE = 29; // distance at zoom = 1 (closer = more miniature/tabletop read; tuned so the smaller house still frames readably)
export const ORBIT_MIN_DISTANCE = ORBIT_BASE_DISTANCE / ZOOM_MAX;
export const ORBIT_MAX_DISTANCE = ORBIT_BASE_DISTANCE / ZOOM_MIN;

/** Scene-side orbit extremes — deliberately wider than the parent zoom range
 *  (ZOOM_MIN/MAX) so the wheel/pinch can dolly in to inspect tiny details and
 *  far enough out to frame the whole enlarged island. The parent Camera.zoom
 *  still clamps to its own range; the bridge echoes the clamped value back so
 *  the zoom-sync effect never snaps the camera back to the narrower band. */
export const CAMERA_MIN_DISTANCE = 2.5; // nose-to-the-grass detail inspection
export const CAMERA_MAX_DISTANCE = 120; // the full island reads as one diorama

/** Target zoom when a hub is selected (goToOwnHub), tuned so the house occupies
 *  ~15–20% of the viewport height. With ART.houseScale the house is ~3.3 scene
 *  units tall; framing at the max zoom lands it ~19% (camera tilt foreshortens
 *  verticals). Clamped to ZOOM_MAX by cameraCenteredOn. */
export const HUB_FRAME_ZOOM = 1.6;

/** The world point currently at screen-center for a given camera + viewport. */
export function cameraToTarget(camera: Camera, viewportW: number, viewportH: number): WorldPoint {
  return {
    x: (viewportW / 2 - camera.x) / camera.zoom,
    y: (viewportH / 2 - camera.y) / camera.zoom,
  };
}

/** zoom → orbit camera distance (higher zoom = closer). */
export function zoomToDistance(zoom: number): number {
  return ORBIT_BASE_DISTANCE / zoom;
}

/** orbit camera distance → zoom (inverse of zoomToDistance). */
export function distanceToZoom(distance: number): number {
  return ORBIT_BASE_DISTANCE / distance;
}

/** Build a parent Camera from an orbit target + distance (uses existing math). */
export function orbitToCamera(target: WorldPoint, distance: number, viewportW: number, viewportH: number): Camera {
  return cameraCenteredOn(target, viewportW, viewportH, distanceToZoom(distance));
}

/** The scene-space target vector for OrbitControls, from a world target point. */
export function targetToSceneVec(target: WorldPoint): THREE.Vector3 {
  return worldToScene(target.x, target.y, 0);
}

/** Palette hex for each hub tone (mirrors the CSS renderer's tones). */
export const TONE_HEX: Record<HubTone, { body: string; roof: string; flag: string }> = {
  purple: { body: "#7C5CFF", roof: "#5B3DE0", flag: "#FF61D6" },
  pink: { body: "#FF61D6", roof: "#D63FA8", flag: "#FFD166" },
  cyan: { body: "#35E0FF", roof: "#1FA8C4", flag: "#7C5CFF" },
  yellow: { body: "#FFD166", roof: "#E0A93F", flag: "#FF61D6" },
  green: { body: "#7DFF9E", roof: "#43C46A", flag: "#35E0FF" },
};

export const EXPIRING_HEX = { body: "#FFD166", roof: "#E0A93F", flag: "#FF61D6" };

export type HubVisualState = "idle" | "sending" | "receiving" | "offline";

/** Derive the visual state from the status string convention (same substrings). */
export function hubVisualState(status: string, offline = false): HubVisualState {
  if (offline) return "offline";
  if (status.includes("Receiving")) return "receiving";
  if (status.includes("Sending")) return "sending";
  return "idle";
}

/** Shared pastel scene colors. */
export const SCENE = {
  bgTop: "#eaf0ff",
  bgBottom: "#fdeffb",
  fog: "#e9e5ff",
  platformTop: "#f5f2ff",
  platformSide: "#d9d2f5",
  platformGlow: "#a78bff",
  grid: "#b9aee6",
  grass: "#bdeecb",
};

/**
 * Central art-direction knobs for the WebGL diorama. Every tunable visual
 * constant lives here so the whole look can be dialed in from one place — no
 * hunting through component files. Purely cosmetic; nothing here touches the
 * world→scene mapping, raycasting, or the camera bridge contract.
 */
export const ART = {
  /** Perceived scale. Houses grow slightly for readability; the platform slab
   *  renders a touch smaller than its logical footprint so the world feels
   *  denser (NOT the coordinate footprint — PLATFORM_W/D stay unchanged). */
  houseScale: 0.5,         // a village object, not the hero — clearly smaller than trees/landmarks

  /**
   * The island landmass (M8b). The world reads as ONE continuous handcrafted island
   * with a coastline sitting in water — not props on a slab. Visual only: the
   * coordinate footprint (PLATFORM_W/D), raycast plane, and worldToScene centering
   * are unchanged, so interaction/sync are identical. Top grass surface stays at y=0.
   */
  island: {
    grassTop: "#7ecb6f",     // richer, slightly deeper green land
    grassEdge: "#69b85f",
    cliff: "#b08a5f",        // warmer soil/rock body under the grass
    cliffDeep: "#7f6440",
    sand: "#f0dfae",         // warm beach sand at the waterline
    sandWet: "#d9c48a",      // darker damp sand right at the surf line
    rock: "#9b9186",         // offshore islets / rocky outcrops
    rockDeep: "#786f64",
    water: "#2a8fc8",        // mid open water
    waterMid: "#2a8fc8",     // 3-stop gradient midpoint (shallow → mid → deep)
    waterDeep: "#1a5689",    // deep navy farther out — richer depth contrast
    waterShallow: "#7fdbd0", // turquoise near shore (read through the transparent surface)
    foam: "#f4fbff",         // white-water rim where waves meet the shore
    driftwood: "#9a8b76",    // weathered grey-brown for driftwood at the waterline
    coastWobble: 0.24,       // base harmonic radius noise (higher = more general irregularity)
    coastPoints: 280,        // outline resolution (higher → smoother coves/points on the irregular coast)
    cornerRadius: 7.5,       // (legacy — unused by the organic outline, kept for reference)
    overhang: 4.8,           // EXPANDED: ~140% larger landmass — substantial single island with room for hubs, paths, buildings, villagers. PLATFORM_W/D (the coordinate/raycast footprint) stay unchanged so interaction/sync are identical.
    footSpread: 1.4,         // submerged base slightly wider than the shore → island rises from the seabed
    /** Island variant themes — each theme overrides the terrain palette while
     *  preserving the same organic coastline and floating-island silhouette. */
    variants: {
      meadow: {              // default: lush green meadow (current island)
        grassTop: "#7ecb6f",
        grassEdge: "#69b85f",
        dirt: "#9a7b52",
        sand: "#f0dfae",
        rock: "#9b9186",
        soilTop: "#6b5540",
        soilMid: "#5a4632",
        soilBot: "#3d2e1f",
        rockLight: "#8a7b66",
        rockDark: "#5c5246",
        cliff: "#b08a5f",     // coastal cliff face for smooth coast transition
      },
      forest: {              // dense forest island: deep greens, mossy browns
        grassTop: "#4a8a3a",
        grassEdge: "#3a6f2e",
        dirt: "#6b5235",
        sand: "#c9b87a",
        rock: "#7a6f62",
        soilTop: "#5a4a35",
        soilMid: "#4a3c2a",
        soilBot: "#352b1e",
        rockLight: "#6b6050",
        rockDark: "#4a4035",
        cliff: "#8a7a5a",
      },
      desert: {              // arid desert island: warm sand, rust reds
        grassTop: "#d4a85e",
        grassEdge: "#c49844",
        dirt: "#a07745",
        sand: "#f5e4c3",
        rock: "#b88a6a",
        soilTop: "#8b6b4a",
        soilMid: "#7a5c3a",
        soilBot: "#5e4530",
        rockLight: "#c49a75",
        rockDark: "#6e4a35",
        cliff: "#c49a6a",
      },
      rocky: {               // rocky mountain island: grays, slate, granite
        grassTop: "#8a9580",
        grassEdge: "#6a7560",
        dirt: "#7a7065",
        sand: "#b8a898",
        rock: "#706860",
        soilTop: "#5a524a",
        soilMid: "#4a423a",
        soilBot: "#3a3530",
        rockLight: "#8a8075",
        rockDark: "#454038",
        cliff: "#857a6e",
      },
      crystal: {             // mystical crystal island: purples, teals, magical
        grassTop: "#8b6fb0",
        grassEdge: "#6b4f90",
        dirt: "#7a6095",
        sand: "#c9a8e8",
        rock: "#5a9aa5",
        soilTop: "#5a4575",
        soilMid: "#4a3565",
        soilBot: "#35254a",
        rockLight: "#6a8a95",
        rockDark: "#3a2a4a",
        cliff: "#6a7a85",
      },
    },
    /** Handcrafted coastline features — named, asymmetric lobes carved into the
     *  outline so no side mirrors another (coves, peninsulas, a rocky headland,
     *  a broad beach). coastRadiusAt(a) below reads these + the harmonic base. */
    coast: {
      detail: 0.11,          // high-frequency crag (small jitter, no visible math)
      asym: 0.10,            // broad one-sided lobe → the outline is not mirror-symmetric
      peninsula: 0.16,       // +x rocky promontory
      cove: 0.20,            // −z sandy bay carved in (broad beach)
      promontory: 0.18,      // −x/+z rocky headland
      beachLobe: 0.06,       // +z gentle outward beach
      shoal: 0.10,           // +x/+z shallow sandbar pushed out (beach shelf)
      inlet: 0.12,           // −x/−z tidal inlet carved in (quiet anchorage)
      shelf: 0.07,           // −x low rocky shelf (mixed shoreline)
      bluff: 0.14,           // −x/−z rocky cliff cape pushing out (craggy west face)
      sandspit: 0.08,        // +x/−z slender sand spit reaching off the cove shoulder
      tidalBay: 0.13,        // −x/+z second shallow bay carved between beach + headland
      aPeninsula: 0.0,
      aCove: -Math.PI / 2,
      aPromontory: 2.4,
      aBeach: Math.PI / 2,
      aShoal: 0.85,
      aInlet: -2.35,
      aShelf: Math.PI,
      aBluff: -2.85,
      aSandspit: -1.1,
      aTidalBay: 1.9,
      wPeninsula: 0.55, wCove: 0.5, wPromontory: 0.42, wBeach: 0.75,
      wShoal: 0.5, wInlet: 0.45, wShelf: 0.6,
      wBluff: 0.38, wSandspit: 0.3, wTidalBay: 0.4,
    },
    /** (legacy) the old finite water planes sized by these multipliers were
     *  replaced by the island-independent multi-ring ocean in platform.tsx —
     *  the keys stay so the ART shape is stable. */
    waterScale: 3.6,
    oceanScale: 22,
    waveAmp: 0.14,           // vertex ripple height on the near-water plane (calm)
    waveSpeed: 0.6,
    thickness: 2.2,          // thinner underside — the island reads as land rising from the sea, not a floating slab
    /** Gentle rolling of the grass lid beyond the open hub zone, so the island
     *  top reads as handcrafted terrain instead of a flat slab. Returns 0 inside
     *  `clear` (the y=0 hub/raycast contract is preserved); ramps to `amp` over
     *  `ramp` units via low-frequency sinusoidal noise. See groundRoll() below. */
    grassRipple: { amp: 0.34, freq: 0.2, clear: 7.5, ramp: 3.0, ridge: 0.16, terrace: 0.06 },
  },

  /** Lighting rig (Pixar/Nintendo miniature). Two moods share the same directions
   *  so shadows stay coherent; only colour/intensity change between day and night.
   *  Tuned for a cinematic, premium read: a warmer key + cooler sky fill + lower
   *  ambient → richer contrast and deeper, coloured shadows (not flat bright). */
  light: {
    day: {
      sunColor: "#ffdf98",   // warm golden key — slightly warmer for a sunset-adjacent glow
      sunIntensity: 2.75,    // stronger key → crisper form modelling + longer-feeling shadows
      sunPosition: [18, 26, 14] as [number, number, number],
      skyColor: "#cfe4ff",   // cool skylight fill
      groundColor: "#ecd9b4",// warm ground bounce
      hemiIntensity: 0.74,   // lower fill ratio → deeper, more painterly key/shadow split
      ambientIntensity: 0.1,// low ambient → cooler, deeper shadows + more contrast
      envIntensity: 0.76,
      fog: "#dfeafe",
      bg: "#eaf2ff",
    },
    night: {
      sunColor: "#a8bcf0",   // softer, slightly brighter moon key — calm, not cold
      sunIntensity: 0.9,
      sunPosition: [-14, 24, -10] as [number, number, number],
      skyColor: "#34407a",   // lifted deep-blue skylight so the scene reads, not oppressively dark
      groundColor: "#252b4e",
      hemiIntensity: 0.5,
      ambientIntensity: 0.13,// enough fill to see the island at night without flattening it
      envIntensity: 0.32,
      fog: "#1e2658",        // slightly lifted fog so distant things fade, not vanish
      bg: "#161d40",
    },
    shadowMapSize: 2048,
    shadowRadius: 3.2,       // softer but still defined — stylized, not mushy
  },

  /** Post-processing (all gated behind the existing postfx software-GPU check).
   *  Bloom for sheen on highlights; a subtle vignette + colour grade for a
   *  polished, handcrafted feel without crushing performance. */
  bloom: { intensity: 0.5, threshold: 0.78, smoothing: 0.32 }, // catches lamps/crystals/bobber sheen without washing the scene
  vignette: { offset: 0.3, darkness: 0.58 },                   // gentle frame focus — premium, not crushed corners
  grade: { saturation: 1.1, contrast: 1.08, brightness: 1.0 }, // richer handcrafted palette, lifted contrast
  contactShadow: { blur: 2.3, opacity: 0.5 },                  // firmer grounding → props read as sitting ON the terrain

  /**
   * Handcrafted terrain — a few large, intentionally placed forms, NOT procedural
   * scatter. All positions are scene-space [x, z] (origin = platform center, where
   * hubs spawn). The center square is deliberately left OPEN and flat so hubs read
   * as the focal point; forms sit in the periphery to frame the scene and funnel
   * the eye inward. The camera looks from +x/+z, so the big backdrop hills live at
   * −x/−z (far "back"). Every form's top respects the y=0 placement contract —
   * hills/rocks rise above y=0 only away from the open hub zone; ponds sink below.
   */
  terrain: {
    grassLight: "#cdeecb",
    grassMid: "#a8e0b4",
    grassDeep: "#8fd2a0",
    rock: "#b9b2d0",
    rockDeep: "#a49bc0",
    water: "#8fd6ff",
    /** Soft domed hills (upper-hemisphere), sit flat on y=0. [x,z], radius, height. */
    hills: [
      { pos: [-11, -8] as [number, number], radius: 6.5, height: 2.6, color: "#8fd2a0" }, // hero backdrop
      { pos: [8, -10] as [number, number], radius: 5.0, height: 2.0, color: "#a8e0b4" },  // layered depth behind
      { pos: [-14.5, 6] as [number, number], radius: 3.2, height: 1.1, color: "#a8e0b4" }, // low front-left accent
      { pos: [11, -1] as [number, number], radius: 3.6, height: 1.5, color: "#a8e0b4" },  // right-side rise (spread elevation)
      { pos: [-5, 12] as [number, number], radius: 3.0, height: 1.2, color: "#cdeecb" },  // low front dome near the meadow
      { pos: [15.5, -3.5] as [number, number], radius: 2.6, height: 0.9, color: "#a8e0b4" }, // outer right knoll — layered rise past the main copse
      { pos: [-6.5, -14] as [number, number], radius: 2.8, height: 1.0, color: "#8fd2a0" },  // back-low mound — depth layer behind the hub
      { pos: [-16.5, 11] as [number, number], radius: 2.2, height: 0.7, color: "#cdeecb" },  // front-left coastal knoll by the stones
    ],
    /** Raised grassy plateau islands (bevelled low cylinders). [x,z], radius, height. */
    islands: [
      { pos: [-15, -2.5] as [number, number], radius: 3.0, height: 0.7, color: "#cdeecb" },
    ],
    /** Layered rock formations — stacked rounded rocks, decreasing size. [x,z], scale. */
    rockFormations: [
      { pos: [13, 7] as [number, number], scale: 1.15 },
      { pos: [-12, 9.5] as [number, number], scale: 0.8 },
    ],
    /** Smooth pond basins — sunken water disc + soft raised grassy rim. [x,z], radius. */
    ponds: [
      { pos: [6, 9] as [number, number], radius: 3.2 },
    ],
  },

  /**
   * Authored environmental zones — the composition layer. Zone CENTERS are hand-
   * placed (macro = handcrafted); within each zone a seeded scatter clusters
   * organically (micro = natural, not a visible grid). Designed to frame the open
   * central hub area (kept clear via clearRadius) and lead the eye toward the
   * terrain hills / future landmarks. Forests climb the M4 hills; meadows fill the
   * soft front-left; rocky bits hug the rock formations; reeds/lilies ring the
   * pond; stepping-stone paths link the gathering space outward. All scene-space.
   */
  zones: {
    clearRadius: 7.0,            // generous open center (hub spawn) + readable gathering space
    treeTrunk: "#8a6a4f",
    treeFoliage: ["#7ed98f", "#8fe3a5", "#69cf88"],
    bush: "#8fe3a5",
    reed: "#7bc47f",
    lilypad: "#7fd6a8",
    pebble: "#b9b2d0",
    pathStone: "#cfc7e6",
    flowerStem: "#6bbf7a",
    flowerColors: ["#ff8fb3", "#ffd166", "#c7a3ff", "#ff9ee0", "#8fd6ff", "#ffffff"],
    /** Forest clumps (trees + a few bushes). Climb/adjoin the M4 hills. */
    forests: [
      { center: [-11, -8] as [number, number], radius: 5.4, trees: 17, bushes: 6, edgeBias: 0.8 }, // hero backdrop hill grove
      { center: [9, -9] as [number, number], radius: 3.6, trees: 10, bushes: 4, edgeBias: 0.9 },    // second-hill copse
      { center: [-14.5, 6] as [number, number], radius: 2.4, trees: 6, bushes: 3, edgeBias: 1.0 },  // front-left accent
      { center: [11, -1] as [number, number], radius: 3.0, trees: 8, bushes: 3, edgeBias: 0.9 },    // right-side rise copse
    ],
    /** Flower meadows (dense low blossoms + occasional bush). */
    meadows: [
      { center: [-7, 6.5] as [number, number], radius: 4.0, flowers: 42, bushes: 3, edgeBias: 1.2 },  // soft front-left field (clears hub zone)
      { center: [4.5, -3] as [number, number], radius: 2.8, flowers: 22, bushes: 0, edgeBias: 1.2 }, // small back-right patch
    ],
    /** Rocky sections (scattered pebbles hugging the M4 rock formations). */
    rocky: [
      { center: [13, 7] as [number, number], radius: 3.2, pebbles: 15, edgeBias: 0.7 },
      { center: [-12, 9.5] as [number, number], radius: 2.4, pebbles: 8, edgeBias: 0.7 },
    ],
    /** Pond surroundings (reeds + bushes on the rim, lily pads on the water). */
    pondsides: [
      { center: [6, 9] as [number, number], radius: 3.5, reeds: 12, bushes: 4, lilypads: 5, waterRadius: 2.7 },
    ],
    /** Decorative stepping-stone paths — lead the eye from the gathering space out. */
    paths: [
      { from: [0.5, 6] as [number, number], to: [5.5, 8.5] as [number, number], stones: 9, jitter: 0.35 },   // toward pond
      { from: [-2, 2.5] as [number, number], to: [-9, -5] as [number, number], stones: 10, jitter: 0.35 },   // toward forest hill
    ],
    /** A few glinting crystals as accent sparkle, placed in the rocky zones. */
    crystals: 5,
    /** Inland grass tuft clusters — small clumps scattered across open meadow
     *  grass so the ground reads as tended/handcrafted, not a bare green plane.
     *  Deterministic seeded scatter within each clump's disc. */
    grassClumps: [
      { center: [-7, 6.5] as [number, number], radius: 5.0, tufts: 34 },  // meadow field
      { center: [4.5, -3] as [number, number], radius: 3.4, tufts: 20 },  // back-right patch
      { center: [-3, -11] as [number, number], radius: 3.0, tufts: 16 },  // front low-dome apron
      { center: [11, -1] as [number, number], radius: 2.6, tufts: 12 },   // right-rise skirt
    ],
  },

  /**
   * Landmarks — 3–5 memorable hero props that define the world's identity and act
   * as navigation beacons ("meet me by the windmill"). Each has a UNIQUE silhouette,
   * height, color balance, and function; none is a variation of another. Placed on
   * different sides so at least one anchors every camera angle, each complementing
   * its zone (spire on the backdrop hill, lighthouse by the pond, windmill over the
   * back-right copse, arch as a front gateway, standing stones in the rocky corner).
   * All well outside the central clearRadius so the gathering space stays readable.
   * Built entirely from existing primitives. Scene-space [x,z].
   */
  landmarks: {
    crystalSpire: {
      pos: [-9, -10] as [number, number], // rises against the hero backdrop hill
      color: "#b98cff",
      glow: "#7C5CFF",
      height: 7.2,
    },
    windmill: {
      pos: [13, -7] as [number, number],  // tall turning silhouette, back-right
      wood: "#c98b5a",
      roof: "#c0554e",
      blade: "#fbf3e0",
      height: 5.4,
      spinSpeed: 0.6,
    },
    lighthouse: {
      pos: [9.5, 11] as [number, number],  // by the pond, front-right; guides to water
      body: "#f6f1ff",
      stripe: "#e8615a",
      lamp: "#ffe9a8",
      height: 6.4,
      beaconSpeed: 1.2,
      beamIntensity: 20.0,  // spotLight that actually illuminates water + land as it sweeps
      beamDistance: 30,
      beamAngle: 0.34,      // cone half-angle (radians) — wide enough to graze both
      beamPenumbra: 0.72,   // soft falloff so the swept light fades gently at its edges
      beamDecay: 1.4,       // gentle distance falloff (2 = physical, too steep for a stylized reach)
      beamOpacity: 0.26,    // additive haze cone opacity — a soft glow trailing the real light
      beamLength: 15,       // visible haze-cone length
      beamTilt: 0.12,       // downward tilt so the cone grazes land + water, not the sky
    },
    stoneArch: {
      pos: [-14, 1] as [number, number],   // front-left gateway between forest + meadow
      stone: "#c3bcd8",
      height: 4.2,
    },
    standingStones: {
      pos: [-12.5, 10] as [number, number], // low mystic ring in the front-left rocky corner
      stone: "#a9a2c4",
      count: 7,
      ringRadius: 1.9,
      height: 2.4,
    },
  },

  /**
   * Ambient life — makes the world feel alive with zero users connected. Design
   * rule (Nintendo, not tech-demo): MOST things stay still; only a few subtle,
   * slow, asynchronous motions play at once. Vegetation sways gently at the group
   * level with distinct phase/speed per species (cheap — no per-instance matrix
   * churn); a couple of flyers trace believable looping paths; pollen drifts with
   * depth; pond ripples stay faint. All amplitudes are deliberately small.
   */
  life: {
    /** Gentle whole-group vegetation sway (radians of tilt). Phase offsets keep
     *  species out of sync so it never reads as one big wobble. */
    sway: {
      trees: { amp: 0.015, speed: 0.6, phase: 0.0 },
      flowers: { amp: 0.05, speed: 0.9, phase: 1.7 },
      reeds: { amp: 0.09, speed: 1.15, phase: 3.1 },
    },
    /** Butterflies — small figure-8 loops drifting over the meadows. */
    butterflies: {
      color: ["#ffd166", "#ff9ee0", "#8fd6ff"],
      count: 3,
      loopA: 1.6, loopB: 1.0, // horizontal figure-8 extents
      speed: 0.35,
      baseHeight: 1.2, bob: 0.35,
      wingSpeed: 14, // fast flutter
      size: 0.16,
    },
    /** Seagulls — distant, slow, soaring with expanded flock presence. Each gull
     *  circles a hand-placed inland orbit spread across meadows, hills and the
     *  village, at varied altitude + speed + direction, so they read as gulls
     *  working the thermals over land. Mostly soaring (wings held) with an
     *  occasional slow beat — calm, not busy. */
    birds: {
      body: "#f4f6fb",   // white/grey gull body
      wing: "#e2e6ef",   // wing membrane
      wingTip: "#4a4a55", // dark tips + trailing edge
      beak: "#f2b23a",
      size: 0.22,        // SMALLER: now reads as true gull silhouette at distance, not too prominent
      flap: 1.3,         // slow, lazy beats
      glide: 0.72,       // mostly soaring — wings held in a shallow V
      glideCycle: 9.5,   // seconds per flap-burst → long glide loop
      count: 10,         // INCREASED: from 5 to 10 for fuller sky presence
      /** Hand-placed inland orbits: fixed positions spread across meadows, hills
       *  and the village so the flock circles over land, not open water. */
      craft: [
        { pos: [5, -6] as [number, number], radius: 9, height: 12, speed: 0.05, dir: 1 },
        { pos: [-8, 4] as [number, number], radius: 11, height: 17, speed: 0.04, dir: -1 },
        { pos: [3, 8] as [number, number], radius: 8, height: 9, speed: 0.06, dir: 1 },
        { pos: [-4, -5] as [number, number], radius: 10, height: 15, speed: 0.045, dir: -1 },
        { pos: [10, 2] as [number, number], radius: 13, height: 19, speed: 0.038, dir: 1 },
        // Additional orbits for extended flock coverage
        { pos: [0, 5] as [number, number], radius: 7, height: 11, speed: 0.055, dir: 1 },
        { pos: [-6, -2] as [number, number], radius: 9.5, height: 14, speed: 0.042, dir: -1 },
        { pos: [8, 10] as [number, number], radius: 6, height: 10, speed: 0.058, dir: 1 },
        { pos: [-10, -8] as [number, number], radius: 8.5, height: 16, speed: 0.048, dir: -1 },
        { pos: [2, -3] as [number, number], radius: 10.5, height: 13, speed: 0.044, dir: 1 },
      ],
    },
    /** Pollen — faint additive motes drifting with slow depth variation. */
    pollen: { color: "#e9dcff", count: 26, size: 0.09, drift: 0.5, rise: 0.35 },
    /** Pond ripples — a few soft expanding rings on the M4 pond basin. */
    ripples: { color: "#bfeaff", count: 3, maxRadius: 2.6, period: 4.5 },
  },

  /**
   * Sky — soft cloud puffs spread across the WHOLE world (not just over the
   * island), at several heights/sizes/speeds. Each drifts slowly along +x and
   * wraps around once it leaves the far edge, so clouds continuously enter and
   * leave over both land and water. Cheap: a handful of billboarded soft sprites.
   * span = half-extent (scene units) they roam within; wrap keeps them looping.
   */
  clouds: {
    color: "#ffffff",
    tint: "#eef4ff",
    // Night: clouds use unlit (MeshBasicMaterial) volumes, so they ignore the
    // lighting rig — their colour must be dimmed here or they glow bright white
    // against the dark sky. Deep blue-grey + lower opacity reads as moonlit haze.
    nightColor: "#313866",
    nightTint: "#262c4e",
    nightOpacity: 0.34,
    span: 60,           // clouds roam x,z within ±span (well past the island + water)
    count: 14,
    heights: [12, 16, 20, 24] as number[],
    sizeRange: [4, 11] as [number, number],
    speedRange: [0.12, 0.4] as [number, number],
    opacity: 0.55,
  },

  /** The village path network — hand-authored routes connecting the hub, the
   *  landmarks, the forest and the shore so the island reads as an intentional
   *  settlement, not props dropped on grass. Each segment is a smooth curve
   *  through its `via` waypoints; `type` picks the surface (dirt ribbon, stepping
   *  stones, or a wooden bridge where it crosses water). All scene-space [x,z]. */
  paths: {
    dirt: "#b98a63",     // warm trodden-earth ribbon
    dirtEdge: "#a87a54",
    stepping: "#cfc7e6", // mirrors the zone path-stones
    wood: "#9a6b4a",     // bridges + docks + benches
    woodDark: "#6f4d34",
    width: 0.95,
    segments: [
      // Hub → lighthouse (dirt), skirting the pond's south edge.
      { type: "dirt", via: [[0.5, 1] as [number, number], [4, 5.5] as [number, number], [7, 8.5] as [number, number], [9.5, 11] as [number, number]], samples: 28 },
      // Hub → windmill (dirt), across the back-right.
      { type: "dirt", via: [[0.5, -1] as [number, number], [5, -3] as [number, number], [9, -5.5] as [number, number], [13, -7] as [number, number]], samples: 26 },
      // Hub → stone arch / meadow (dirt), front-left.
      { type: "dirt", via: [[-0.5, 1] as [number, number], [-5, 1.2] as [number, number], [-10, 1.1] as [number, number], [-14, 1] as [number, number]], samples: 26 },
      // Hub → forest / crystal spire (stepping stones up the hill).
      { type: "stepping", via: [[-0.5, -1.5] as [number, number], [-3, -3.5] as [number, number], [-6, -6] as [number, number], [-9, -10] as [number, number]], samples: 11 },
      // Pond boardwalk — a small wooden bridge crossing the pond basin.
      { type: "bridge", via: [[3.5, 7] as [number, number], [5, 8] as [number, number], [7, 9.5] as [number, number], [8.5, 11] as [number, number]], samples: 12 },
    ],
  },

  /** A small handful of stylized villagers going about calm idle lives — life on
   *  the island without crowding it. Each is hand-placed (scene-space [x,z]) with
   *  an activity; walkers follow a route. Cheap: a few low-poly meshes each. */
  villagers: {
    skin: "#e8c39e",
    hair: ["#3a2a1a", "#5a4632", "#7a5a3a", "#c9a86a"],
    shirt: ["#d96b6b", "#6b9fd9", "#6bcb9f", "#d9b36b", "#9f6bd9", "#d96bc1"],
    pants: "#5a5048",
    speed: 0.9,        // walk speed (scene units/sec)
    bob: 0.05,         // gentle walk bob
    /** Expanded villager list with actual professions/jobs instead of simple
     *  looping activities. Each has appropriate props and behavior patterns. */
    list: [
      // Farmers tending crops near the meadow
      { activity: "farm", pos: [6, 8] as [number, number], shirt: 2, tool: "hoe" },
      { activity: "farm", pos: [7.5, 8.5] as [number, number], shirt: 4, tool: "watering" },
      // Fisher at the pond with fishing rod
      { activity: "fish", pos: [4.5, 9.5] as [number, number], shirt: 1, tool: "rod" },
      // Miner working near rocky areas with pickaxe
      { activity: "mine", pos: [12, 6] as [number, number], shirt: 3, tool: "pickaxe" },
      // Woodcutter near forest edge with axe
      { activity: "chop", pos: [-8, -7] as [number, number], shirt: 5, tool: "axe" },
      // Carrier transporting goods
      { activity: "carry", pos: [-6, 1.2] as [number, number], route: [[-6, 1.2] as [number, number], [-10, 1.1] as [number, number]], shirt: 4 },
      // Walkers on the paths (travelers, not workers)
      { activity: "walk", pos: [0.5, -1] as [number, number], route: [[0.5, -1] as [number, number], [5, -3] as [number, number], [9, -5.5] as [number, number], [13, -7] as [number, number]], shirt: 0 },
      { activity: "walk", pos: [8, 4] as [number, number], route: [[8, 4] as [number, number], [12, 8] as [number, number], [8, 4] as [number, number]], shirt: 2 },
      // People resting and socializing
      { activity: "bench", pos: [4.5, 7.5] as [number, number], shirt: 1 },
      { activity: "talk", pos: [-12.5, 2.2] as [number, number], shirt: 5 },
      // Crafter working at a workstation
      { activity: "craft", pos: [-11, -3] as [number, number], shirt: 0, tool: "hammer" },
      // Shepherd tending to animals (implied, no actual animals yet)
      { activity: "herd", pos: [-3, 10] as [number, number], shirt: 3, tool: "staff" },
    ],
  },
} as const;

/**
 * The handcrafted island coastline — a deterministic, asymmetric radius factor
 * at parametric angle `a` (0..2π). Used by islandShape (the land mesh outline),
 * by shoreline prop placement, and by groundRoll's coast fade, so they all share
 * ONE outline and can never drift apart. Built from a harmonic base (general
 * irregularity) + named lobes (a peninsula, a sandy cove, a rocky headland, a
 * broad beach) on fixed angles, so no side mirrors another and the coast reads
 * as carved, not generated. Cosmetic only — the coordinate footprint is untouched.
 */
function coastBump(a: number, center: number, width: number): number {
  // Wrapped angular distance → a smooth cos bump (1 at `center`, 0 at ±`width`).
  let d = a - center;
  d = Math.atan2(Math.sin(d), Math.cos(d)); // wrap to [-π, π]
  const ad = Math.abs(d);
  if (ad >= width) return 0;
  return Math.cos((ad / width) * (Math.PI / 2));
}

export function coastRadiusAt(a: number): number {
  const I = ART.island;
  const C = I.coast;
  const w = I.coastWobble;
  let n = 1;
  // Harmonic base — four crossing sines at varied freq/phase (general wobble).
  n += w * (Math.sin(a * 3 + 0.6) * 0.5 + Math.sin(a * 5 + 2.1) * 0.3 + Math.sin(a * 2 + 4.2) * 0.2 + Math.sin(a * 7 + 0.8) * 0.12);
  n += w * C.detail * (Math.sin(a * 11 + 1.3) * 0.7 + Math.sin(a * 17 + 4.0) * 0.3); // fine craggy jitter (small)
  n += C.asym * Math.sin(a + 0.3);            // broad one-sided lobe (no mirror)
  // Named handcrafted features.
  n += C.peninsula * coastBump(a, C.aPeninsula, C.wPeninsula);
  n -= C.cove * coastBump(a, C.aCove, C.wCove);            // sandy bay carved in
  n += C.promontory * coastBump(a, C.aPromontory, C.wPromontory);
  n += C.beachLobe * coastBump(a, C.aBeach, C.wBeach);
  n += C.shoal * coastBump(a, C.aShoal, C.wShoal);         // shallow sandbar out
  n -= C.inlet * coastBump(a, C.aInlet, C.wInlet);         // tidal inlet carved in
  n += C.shelf * coastBump(a, C.aShelf, C.wShelf);         // low rocky shelf
  n += C.bluff * coastBump(a, C.aBluff, C.wBluff);         // rocky cliff cape
  n += C.sandspit * coastBump(a, C.aSandspit, C.wSandspit); // slender sand spit
  n -= C.tidalBay * coastBump(a, C.aTidalBay, C.wTidalBay); // second shallow bay
  return n;
}

/** Shared horizon-fog band (scene fog + the water shader run the SAME ramp so
 *  the ocean melts into the sky with zero seam). The farthest orbit distance
 *  (~120) plus the widest possible target offset stays well inside FOG_FAR,
 *  so nothing past the band is ever readable — that is what lets the ocean
 *  read as infinite without a visible mesh edge. */
export const FOG_NEAR = 75;
export const FOG_FAR = 190;

/** Surface level of the composed pond basins (terrain dips to POND_FLOOR below
 *  it; lily pads + ripples float just above it). */
export const POND_WATER_Y = -0.18;

/**
 * Gentle rolling of the grass lid beyond the open hub zone — low-frequency
 * sinusoidal noise that returns 0 inside `clear` (the y=0 hub/raycast contract
 * is preserved) and ramps to ±amp over `ramp` units. Deterministic (no
 * Date/random) so the grass undulation is stable across renders. Cosmetic only.
 *
 * Three fades keep it coherent with the rest of the island:
 *  - hill fade: →0 under/around the dome hills so the bulging grass never
 *    pokes through a hill mesh (the dome is the ground there).
 *  - pond fade: →0 around pond basins so the raised grassy rim shows and the
 *    grass never clips through the pond water/rim.
 *  - coast fade: →0 in a band inside the REAL coastline (via coastRadiusAt) so
 *    the grass edge meets the sand flat — no undulating lip at the beach, and
 *    the grass never bulges past the shore into the water.
 */
export function groundRoll(x: number, z: number): number {
  const g = ART.island.grassRipple;
  const d = Math.hypot(x, z);
  if (d <= g.clear) return 0;
  // Three low-frequency sines + a slow diagonal + two small higher-frequency
  // octaves → smooth, non-repeating hummocks with natural shallow valleys.
  const n = Math.sin(x * g.freq + 1.7) * 0.6
          + Math.sin(z * g.freq * 1.3 + 0.4) * 0.4
          + Math.sin((x + z) * g.freq * 0.7 + 2.3) * 0.3
          + Math.sin(x * g.freq * 2.7 + 5.1) * 0.15
          + Math.sin(z * g.freq * 1.9 + 3.3) * 0.12
          + Math.sin((x - z) * g.freq * 2.2 + 0.9) * (g.ridge ?? 0); // crossing ridge octave → subtle erosion creases
  // Smoothstep ramp 0→1 over `ramp` units past the clear edge, then hold at full.
  const r = THREE.MathUtils.clamp((d - g.clear) / g.ramp, 0, 1);
  const w = r * r * (3 - 2 * r);
  // Fade to 0 around the dome hills (1 outside, 0 at a hill centre).
  let hillFade = 1;
  for (const h of ART.terrain.hills) {
    const hr = Math.hypot(x - h.pos[0], z - h.pos[1]);
    if (hr < h.radius * 1.2) {
      const t = THREE.MathUtils.clamp(hr / (h.radius * 1.2), 0, 1);
      if (t < hillFade) hillFade = t;
    }
  }
  // Pond fade: flatten around pond basins so the rim shows, not a hummock.
  let pondFade = 1;
  for (const p of ART.terrain.ponds) {
    const pr = Math.hypot(x - p.pos[0], z - p.pos[1]);
    if (pr < p.radius * 1.4) {
      const t = THREE.MathUtils.clamp(pr / (p.radius * 1.4), 0, 1);
      if (t < pondFade) pondFade = t;
    }
  }
  // Coast fade: flat in a band inside the REAL coastline (coastRadiusAt), so the
  // grass meets the sand flat regardless of coves/promontories.
  const halfW = (PLATFORM_W * ART.island.overhang) / 2;
  const halfH = (PLATFORM_D * ART.island.overhang) / 2;
  const a = Math.atan2(z / halfH, x / halfW);
  const rho = Math.hypot(x / halfW, z / halfH);
  const coastR = coastRadiusAt(a);
  const coastFade = THREE.MathUtils.clamp((coastR - rho) / 0.22, 0, 1);
  // Gentle terracing — a smooth raised band (cubed sine, no hard step) adds faint
  // layered ledges to the rolling ground so it reads as formed terrain, not noise.
  const tb = Math.max(0, Math.sin(d * 0.9 + x * 0.06));
  const terrace = tb * tb * tb * (g.terrace ?? 0);
  return ((n / 1.73) * g.amp + terrace) * w * hillFade * pondFade * coastFade; // normalize (sines sum ±1.73) → ±amp
}

/**
 * THE terrain surface — single source of truth for ground height at a scene-space
 * [x,z]. The island's displaced heightfield (platform.tsx) samples this exact
 * function, and EVERY prop/agent/path samples it for placement, so nothing can
 * ever sink into or float above the ground. Composed of:
 *  - dome hills (upper-hemisphere profile),
 *  - plateau domes (smooth quartic falloff — no hard cylinder edge),
 *  - the rolled grass lid (groundRoll),
 *  - pond basins (a smooth dip down to the basin floor),
 *  - the coast fade (groundRoll already flattens at the coastline edge).
 *  Interior features compose with MAX so overlapping forms never cancel.
 *  Beyond the coastline the ground simply drops away (the platform mesh extends
 *  slightly past the outline, creating a natural cliff-edge silhouette).
 */
export function terrainHeightAt(x: number, z: number): number {
  let y = groundRoll(x, z);
  for (const h of ART.terrain.hills) {
    const r = Math.hypot(x - h.pos[0], z - h.pos[1]);
    if (r < h.radius) {
      const n = r / h.radius; // 0 at center → 1 at rim
      y = Math.max(y, h.height * Math.sqrt(Math.max(0, 1 - n * n)));
    }
  }
  // Plateaus as smooth domes (quartic falloff) — the old flat bevelled cylinder
  // had a visible geometric edge; this melts into the surrounding ground.
  for (const isl of ART.terrain.islands) {
    const r = Math.hypot(x - isl.pos[0], z - isl.pos[1]);
    if (r < isl.radius) {
      const n = r / isl.radius;
      const f = Math.max(0, 1 - n * n);
      y = Math.max(y, isl.height * f * f);
    }
  }
  // Pond basins — blend the surface down toward the basin floor near the center
  // so walkers/paths crossing the rim never float over a hidden dip.
  for (const p of ART.terrain.ponds) {
    const r = Math.hypot(x - p.pos[0], z - p.pos[1]);
    if (r < p.radius * 1.25) {
      const n = r / p.radius;
      const t = THREE.MathUtils.clamp((n - 0.6) / 0.65, 0, 1); // 0 inside → 1 at the outer rim
      const s = t * t * (3 - 2 * t);
      y = y * s + POND_FLOOR * (1 - s);
    }
  }
  return y;
}

/** Pond basin floor height (blended toward at pond centers). */
const POND_FLOOR = -0.55;

/** Night sky background + moon tint (used by the day/night lighting swap). */
export const NIGHT_BG_TOP = "#1b2450";
export const NIGHT_BG_BOTTOM = "#2a2350";
