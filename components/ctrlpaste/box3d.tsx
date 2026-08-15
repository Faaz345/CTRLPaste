"use client";

import type { CSSProperties, ReactNode } from "react";

/**
 * Volumetric CSS 3D primitives.
 *
 * THE ONE RULE that makes this genuinely 3D and not billboarded: every solid
 * sits flat on the world plane and builds its height along the plane's local
 * +Z (translateZ). The world's own rotateX tilt (applied by the tilt wrapper in
 * world-canvas) is what reveals the walls, roof, and depth. Objects NEVER
 * counter-rotate to face the camera — that would flatten them into sprites.
 *
 * Coordinate convention (matches the tilted world plane):
 *   +x → right, +y → "into" the board, +z → up out of the ground.
 * A box's base sits at z=0; it rises to z=h. The bottom face is never drawn
 * (never visible from above the ground).
 */

const EDGE = "1.5px solid rgba(40, 28, 78, 0.55)";

/** Mix helper — leans a color toward light or a dark ink for face shading. */
function shade(color: string, pct: number, toward: "light" | "dark"): string {
  const target = toward === "light" ? "white" : "#2a1b52";
  return `color-mix(in srgb, ${color} ${pct}%, ${target})`;
}

export type BoxFaces = {
  /** Content rendered inside the front (−y) face, in its own 2D plane. */
  front?: ReactNode;
};

/**
 * A cuboid solid: width w (x), depth d (y), height h (z), base at z=z0.
 * Five faces (top + 4 walls) assembled under the parent's preserve-3d context.
 * The parent MUST carry `transform-style: preserve-3d`.
 *
 * Lighting is baked per-face from a single key light in the upper-left/front:
 * top is brightest, front/right catch light, left/back fall into shade — the
 * free directional shading that reads as a lit solid.
 */
export function Box3D({
  w,
  d,
  h,
  z0 = 0,
  color,
  radius = 0,
  topRadius,
  faces,
  edge = EDGE,
  topInsetShadow = true,
}: {
  w: number;
  d: number;
  h: number;
  z0?: number;
  color: string;
  /** Rounds the vertical wall corners (border-radius) — soft toy-model look. */
  radius?: number;
  /** Separate radius for the top face (blobs/plinths want a rounder cap). */
  topRadius?: number;
  faces?: BoxFaces;
  edge?: string;
  topInsetShadow?: boolean;
}) {
  const top = shade(color, 82, "light");
  const front = shade(color, 88, "light");
  const right = shade(color, 74, "dark");
  const left = shade(color, 62, "dark");
  const back = shade(color, 55, "dark");

  const wall = (fw: number, fh: number, bg: string, transform: string, extra?: CSSProperties): CSSProperties => ({
    position: "absolute",
    boxSizing: "border-box",
    left: -fw / 2,
    top: -fh / 2,
    width: fw,
    height: fh,
    background: bg,
    border: edge,
    borderRadius: radius,
    transform,
    ...extra,
  });

  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transformStyle: "preserve-3d", transform: `translateZ(${z0}px)` }}>
      {/* Back wall (+y) — deepest shade, drawn first so nearer faces overlap it. */}
      <div style={wall(w, h, back, `translate3d(0, ${d / 2}px, ${h / 2}px) rotateX(90deg)`)} />
      {/* Left wall (−x). */}
      <div style={wall(d, h, left, `translate3d(${-w / 2}px, 0, ${h / 2}px) rotateY(90deg) rotateX(90deg)`)} />
      {/* Right wall (+x). */}
      <div style={wall(d, h, `linear-gradient(120deg, ${shade(color, 80, "dark")}, ${right})`, `translate3d(${w / 2}px, 0, ${h / 2}px) rotateY(90deg) rotateX(90deg)`)} />
      {/* Front wall (−y) — carries doors/windows via faces.front. */}
      <div style={wall(w, h, `linear-gradient(135deg, ${front}, ${color})`, `translate3d(0, ${-d / 2}px, ${h / 2}px) rotateX(90deg)`)}>
        {faces?.front}
      </div>
      {/* Top cap (z=h) — brightest, lies flat parallel to the ground. */}
      <div
        style={{
          position: "absolute",
          boxSizing: "border-box",
          left: -w / 2,
          top: -d / 2,
          width: w,
          height: d,
          background: `linear-gradient(135deg, ${shade(color, 94, "light")}, ${top})`,
          border: edge,
          borderRadius: topRadius ?? radius,
          transform: `translateZ(${h}px)`,
          boxShadow: topInsetShadow ? "inset 6px 6px 0 rgba(255,255,255,0.25), inset -6px -6px 0 rgba(48,32,93,0.12)" : undefined,
        }}
      />
    </div>
  );
}

/**
 * A gable roof: two rectangular slopes hinged on a ridge line at z=h, plus two
 * triangular gable ends filling the front/back peaks. Sits atop a box of the
 * same footprint. All faces build in +Z — the world tilt shows the pitch.
 */
export function GableRoof3D({
  w,
  d,
  wallH,
  peak,
  color,
  overhang = 3,
  edge = EDGE,
}: {
  w: number;
  d: number;
  /** Height of the walls this roof caps (roof base sits here). */
  wallH: number;
  /** How far the ridge rises above the walls. */
  peak: number;
  color: string;
  overhang?: number;
  edge?: string;
}) {
  const eaveRun = d / 2 + overhang;
  const slopeLen = Math.hypot(eaveRun, peak);
  const pitch = (Math.atan2(peak, eaveRun) * 180) / Math.PI;
  const roofW = w + overhang * 2;
  const light = shade(color, 88, "light");
  const dark = shade(color, 84, "dark");

  const slope = (bg: string, extraTransform: string): CSSProperties => ({
    position: "absolute",
    boxSizing: "border-box",
    left: -roofW / 2,
    top: 0,
    width: roofW,
    height: slopeLen,
    background: bg,
    border: edge,
    borderRadius: "3px 3px 0 0",
    transformOrigin: "50% 0%",
    transform: `translate3d(0, 0, ${wallH + peak}px) rotateX(${90 + pitch}deg) ${extraTransform}`,
  });

  const gable = (yOff: number, bg: string): CSSProperties => ({
    position: "absolute",
    left: -w / 2,
    top: -peak,
    width: w,
    height: peak,
    background: bg,
    clipPath: "polygon(50% 0, 100% 100%, 0 100%)",
    transformOrigin: "50% 100%",
    transform: `translate3d(0, ${yOff}px, ${wallH}px) rotateX(90deg)`,
  });

  return (
    <>
      <div style={gable(-d / 2, shade(color, 78, "light"))} />
      <div style={gable(d / 2, shade(color, 60, "dark"))} />
      <div style={slope(`linear-gradient(160deg, ${dark}, ${shade(color, 90, "dark")})`, "rotateY(180deg)")} />
      <div style={slope(`linear-gradient(160deg, ${light}, ${color})`, "")} />
    </>
  );
}

/**
 * A 4-sided pyramid (cone-ish) for pine canopies and pointed roofs. Four
 * triangular faces meet at an apex directly above the base center.
 */
export function Pyramid3D({
  w,
  d,
  h,
  z0 = 0,
  color,
  edge = EDGE,
}: {
  w: number;
  d: number;
  h: number;
  z0?: number;
  color: string;
  edge?: string;
}) {
  const halfW = w / 2;
  const halfD = d / 2;
  const slopeYZ = Math.hypot(halfD, h);
  const pitchX = (Math.atan2(h, halfD) * 180) / Math.PI;
  const slopeXZ = Math.hypot(halfW, h);
  const pitchY = (Math.atan2(h, halfW) * 180) / Math.PI;

  const face = (bw: number, bh: number, bg: string, transform: string): CSSProperties => ({
    position: "absolute",
    left: -bw / 2,
    top: 0,
    width: bw,
    height: bh,
    background: bg,
    border: edge,
    borderBottom: "none",
    clipPath: "polygon(50% 0, 100% 100%, 0 100%)",
    transformOrigin: "50% 0%",
    transform,
  });

  const light = shade(color, 90, "light");
  const mid = color;
  const dark = shade(color, 78, "dark");
  const darker = shade(color, 62, "dark");

  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transformStyle: "preserve-3d", transform: `translateZ(${z0}px)` }}>
      {/* front (−y) / back (+y): base runs along x (width w), tilts about x-axis */}
      <div style={face(w, slopeYZ, `linear-gradient(180deg, ${light}, ${mid})`, `translate3d(0, ${-halfD}px, ${h}px) rotateX(${180 - pitchX}deg)`)} />
      <div style={face(w, slopeYZ, `linear-gradient(180deg, ${darker}, ${dark})`, `translate3d(0, ${halfD}px, ${h}px) rotateX(${pitchX}deg)`)} />
      {/* left (−x) / right (+x): base runs along y (width d), tilts about y-axis */}
      <div style={face(d, slopeXZ, `linear-gradient(180deg, ${dark}, ${darker})`, `translate3d(${-halfW}px, 0, ${h}px) rotateZ(90deg) rotateX(${180 - pitchY}deg)`)} />
      <div style={face(d, slopeXZ, `linear-gradient(180deg, ${light}, ${mid})`, `translate3d(${halfW}px, 0, ${h}px) rotateZ(-90deg) rotateX(${180 - pitchY}deg)`)} />
    </div>
  );
}

/**
 * A flat blurred contact shadow that lies ON the ground plane (z=0, no
 * counter-rotation) so it stretches under a solid exactly the way the world
 * tilt renders the floor. This is the shadow the reference art grounds every
 * object with.
 */
export function ContactShadow({ w, d, opacity = 0.28 }: { w: number; d: number; opacity?: number }) {
  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        left: -w / 2,
        top: -d / 2,
        width: w,
        height: d,
        borderRadius: "50%",
        background: `radial-gradient(ellipse at 50% 50%, rgba(38,26,72,${opacity}), transparent 70%)`,
        filter: "blur(4px)",
        transform: "translateZ(0.5px)",
      }}
    />
  );
}
