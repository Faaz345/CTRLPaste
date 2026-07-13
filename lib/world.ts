import type { HubTone } from "@/components/ctrlpaste/hub-building";

/** Logical size of the infinite-feeling world, in world units (px at zoom 1). */
export const WORLD_WIDTH = 4000;
export const WORLD_HEIGHT = 3000;

export const ZOOM_MIN = 0.6;
export const ZOOM_MAX = 1.6;
export const ZOOM_DEFAULT = 1;

/** How far the camera may pan past the world bounds before clamping. */
const PAN_MARGIN = 420;

/** Minimum world-unit distance from a click to count as "near" a hub. */
export const HUB_PROXIMITY_RADIUS = 170;

export type Camera = { x: number; y: number; zoom: number };
export type WorldPoint = { x: number; y: number };
export type ScreenPoint = { x: number; y: number };

export type AnonymousHub = {
  id: string;
  x: number;
  y: number;
  tone: HubTone;
  name: string;
  status: string;
};

export type Decoration = {
  id: string;
  x: number;
  y: number;
  kind: "tree" | "bush" | "stone" | "pond";
  scale: number;
};

/** Deterministic anonymous hubs, hand-placed so the world always feels alive on arrival. */
export const ANONYMOUS_HUBS: AnonymousHub[] = [
  { id: "a", x: 900, y: 620, tone: "green", name: "PixelPanda", status: "Sending" },
  { id: "b", x: 2050, y: 480, tone: "cyan", name: "CodeNinja", status: "Receiving" },
  { id: "c", x: 3120, y: 940, tone: "purple", name: "NeonFox", status: "Sharing" },
  { id: "d", x: 1120, y: 1620, tone: "pink", name: "ByteBunny", status: "Sending" },
  { id: "e", x: 2860, y: 1980, tone: "yellow", name: "SkyWalker", status: "Idle" },
  { id: "f", x: 1780, y: 2260, tone: "cyan", name: "DevDuck", status: "Receiving" },
  { id: "g", x: 2380, y: 1420, tone: "pink", name: "CryptoCat", status: "Idle" },
];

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
      const tooCloseToHub = ANONYMOUS_HUBS.some(hub => Math.hypot(hub.x - x, hub.y - y) < 220);
      if (tooCloseToHub) continue;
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

export function clampCamera(camera: Camera, viewportWidth: number, viewportHeight: number): Camera {
  const scaledWidth = WORLD_WIDTH * camera.zoom;
  const scaledHeight = WORLD_HEIGHT * camera.zoom;
  const minX = Math.min(PAN_MARGIN, viewportWidth - scaledWidth - PAN_MARGIN);
  const maxX = Math.max(PAN_MARGIN, viewportWidth - scaledWidth + PAN_MARGIN);
  const minY = Math.min(PAN_MARGIN, viewportHeight - scaledHeight - PAN_MARGIN);
  const maxY = Math.max(PAN_MARGIN, viewportHeight - scaledHeight + PAN_MARGIN);
  return {
    zoom: camera.zoom,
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
