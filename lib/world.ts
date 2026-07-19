import type { HubTone } from "@/components/ctrlpaste/hub-building";

/** Stable tone for a live hub, hashed from its id so it never flickers. */
export function toneForId(id: string): HubTone {
  const tones: HubTone[] = ["green", "cyan", "purple", "pink", "yellow"];
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) >>> 0;
  return tones[hash % tones.length];
}

/** Logical size of the infinite-feeling world, in world units (px at zoom 1). */
export const WORLD_WIDTH = 4000;
export const WORLD_HEIGHT = 3000;

export const ZOOM_MIN = 0.6;
export const ZOOM_MAX = 1.6;
export const ZOOM_DEFAULT = 1;

/** Minimum world-unit distance from a click to count as "near" a hub. */
export const HUB_PROXIMITY_RADIUS = 170;

export type Camera = { x: number; y: number; zoom: number };
export type WorldPoint = { x: number; y: number };
export type ScreenPoint = { x: number; y: number };

export type Decoration = {
  id: string;
  x: number;
  y: number;
  kind: "tree" | "bush" | "stone" | "pond";
  scale: number;
};

/** Deterministic ambient decor floating in world space — clouds drift, particles twinkle. */
export const AMBIENT_CLOUDS: { id: string; x: number; y: number; scale: number; duration: number }[] = [
  { id: "c1", x: 1500, y: 900, scale: 1.1, duration: 26 },
  { id: "c2", x: 2400, y: 820, scale: 0.85, duration: 32 },
  { id: "c3", x: 2900, y: 1300, scale: 1.25, duration: 29 },
  { id: "c4", x: 1300, y: 1400, scale: 0.95, duration: 34 },
  { id: "c5", x: 2600, y: 1950, scale: 1.05, duration: 28 },
  { id: "c6", x: 1600, y: 2200, scale: 1.15, duration: 31 },
  { id: "c7", x: 2100, y: 1500, scale: 0.9, duration: 30 },
];

export const AMBIENT_PARTICLES: { id: string; x: number; y: number; color: string; duration: number }[] = (() => {
  const random = seededRandom(23);
  const colors = ["#7C5CFF", "#FF61D6", "#35E0FF", "#FFD166", "#7DFF9E"];
  return Array.from({ length: 34 }, (_, index) => ({
    id: `p-${index}`,
    x: random() * WORLD_WIDTH,
    y: random() * WORLD_HEIGHT,
    color: colors[index % colors.length],
    duration: 5 + random() * 6,
  }));
})();

/** Small deterministic PRNG so decoration scatter is stable across renders/sessions. */
function seededRandom(seed: number) {
  let value = seed % 2147483647;
  if (value <= 0) value += 2147483646;
  return () => {
    value = (value * 48271) % 2147483647;
    return (value - 1) / 2147483646;
  };
}

const DECORATION_KINDS: Decoration["kind"][] = ["tree", "bush", "stone", "pond"];

export function generateDecorations(seed = 7): Decoration[] {
  const random = seededRandom(seed);
  const decorations: Decoration[] = [];
  const cell = 460;
  let index = 0;
  for (let x = cell / 2; x < WORLD_WIDTH; x += cell) {
    for (let y = cell / 2; y < WORLD_HEIGHT; y += cell) {
      if (random() > 0.42) continue;
      const jitterX = (random() - 0.5) * cell * 0.6;
      const jitterY = (random() - 0.5) * cell * 0.6;
      decorations.push({
        id: `deco-${index++}`,
        x: x + jitterX,
        y: y + jitterY,
        kind: DECORATION_KINDS[Math.floor(random() * DECORATION_KINDS.length)],
        scale: 0.7 + random() * 0.6,
      });
    }
  }
  return decorations;
}

/**
 * Smallest zoom at which the finite world still fully covers the given viewport.
 * This is what guarantees the camera can never see past the world edge into
 * empty space — the root cause of the "large whitespace" and "decorations
 * vanish when zooming out" bugs. The world never resizes; only this floor moves
 * with the viewport so every screen size sees the same world, cover-fitted.
 */
export function coverZoom(viewportWidth: number, viewportHeight: number): number {
  return Math.max(viewportWidth / WORLD_WIDTH, viewportHeight / WORLD_HEIGHT);
}

/** Effective min zoom for a viewport: never below the cover floor. */
export function minZoomFor(viewportWidth: number, viewportHeight: number): number {
  return Math.max(ZOOM_MIN, coverZoom(viewportWidth, viewportHeight));
}

/**
 * Clamps the camera so the world always fills the viewport with no gaps.
 * Zoom is floored to the cover zoom, then x/y are constrained to keep the
 * scaled world edges flush with (or beyond) the viewport edges — strictly, with
 * no pan margin, so no out-of-world void is ever revealed.
 */
export function clampCamera(camera: Camera, viewportWidth: number, viewportHeight: number): Camera {
  const zoom = Math.min(ZOOM_MAX, Math.max(minZoomFor(viewportWidth, viewportHeight), camera.zoom));
  const scaledWidth = WORLD_WIDTH * zoom;
  const scaledHeight = WORLD_HEIGHT * zoom;
  // With cover zoom guaranteed, scaled >= viewport, so max >= min (well-formed).
  const minX = viewportWidth - scaledWidth; // right edge flush
  const maxX = 0; // left edge flush
  const minY = viewportHeight - scaledHeight;
  const maxY = 0;
  return {
    zoom,
    x: Math.min(maxX, Math.max(minX, camera.x)),
    y: Math.min(maxY, Math.max(minY, camera.y)),
  };
}

/** Converts a point in screen space (relative to the canvas element) into world space. */
export function screenToWorld(point: ScreenPoint, camera: Camera): WorldPoint {
  return { x: (point.x - camera.x) / camera.zoom, y: (point.y - camera.y) / camera.zoom };
}

/** Converts a point in world space into screen space (relative to the canvas element). */
export function worldToScreen(point: WorldPoint, camera: Camera): ScreenPoint {
  return { x: point.x * camera.zoom + camera.x, y: point.y * camera.zoom + camera.y };
}

/** Camera that centers the viewport on a given world point at a given zoom. */
export function cameraCenteredOn(target: WorldPoint, viewportWidth: number, viewportHeight: number, zoom = ZOOM_DEFAULT): Camera {
  return { zoom, x: viewportWidth / 2 - target.x * zoom, y: viewportHeight / 2 - target.y * zoom };
}

export function zoomAt(camera: Camera, cursor: ScreenPoint, nextZoom: number): Camera {
  const clampedZoom = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, nextZoom));
  const worldPoint = screenToWorld(cursor, camera);
  return {
    zoom: clampedZoom,
    x: cursor.x - worldPoint.x * clampedZoom,
    y: cursor.y - worldPoint.y * clampedZoom,
  };
}

export function distance(a: WorldPoint, b: WorldPoint): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}
