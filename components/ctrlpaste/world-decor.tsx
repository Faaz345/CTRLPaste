"use client";

import { Box3D, ContactShadow, Pyramid3D } from "@/components/ctrlpaste/box3d";

/**
 * Volumetric world decor. Every object here is a real +Z solid sitting on the
 * ground plane — trunks with foliage volumes, faceted rocks, layered clouds.
 * NONE of them counter-rotate to face the camera; the world's own tilt reveals
 * their depth. Ponds are the sole exception and stay flat (water lies flat, so
 * that is physically correct, not a billboard).
 *
 * A tiny deterministic hash off the decoration id chooses per-instance variants
 * so the scatter looks organic but never reshuffles between renders.
 */
function hash(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return h;
}

/** A tree: a chunky trunk rising +z, capped by 1–2 volumetric foliage masses.
 * Even ids grow a rounded broadleaf canopy (stacked blobs); odd ids grow a
 * conifer (a pyramid cone) — two silhouettes for variety. */
export function Tree({ id, scale = 1 }: { id: string; scale?: number }) {
  const conifer = hash(id) % 2 === 0;
  const trunk = "#8a6a3f";
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transformStyle: "preserve-3d", transform: `scale(${scale})` }}>
      <ContactShadow w={34} d={30} opacity={0.24} />
      <Box3D w={9} d={9} h={20} color={trunk} radius={3} topInsetShadow={false} />
      {conifer ? (
        <>
          <Pyramid3D w={34} d={34} h={26} z0={16} color="#4fbf6f" />
          <Pyramid3D w={26} d={26} h={22} z0={30} color="#5fd07f" />
        </>
      ) : (
        <>
          <Box3D w={32} d={32} h={22} z0={18} color="#5bc97b" radius={16} topRadius={16} />
          <Box3D w={22} d={22} h={16} z0={34} color="#74dd90" radius={11} topRadius={11} />
        </>
      )}
    </div>
  );
}

/** A bush: two or three low overlapping foliage volumes — no trunk. */
export function Bush({ id, scale = 1 }: { id: string; scale?: number }) {
  const wide = hash(id) % 3 === 0;
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transformStyle: "preserve-3d", transform: `scale(${scale})` }}>
      <ContactShadow w={30} d={22} opacity={0.2} />
      <Box3D w={24} d={20} h={13} color="#63cf85" radius={10} topRadius={12} />
      <Box3D w={16} d={14} h={16} z0={4} color="#74dd90" radius={8} topRadius={9} />
      {wide && <Box3D w={13} d={12} h={11} z0={2} color="#5bc97b" radius={6} topRadius={7} />}
    </div>
  );
}

/** A rock: a squat faceted boulder with real depth — a low box plus a smaller
 * offset box so the silhouette isn't a plain cuboid. */
export function Rock({ id, scale = 1 }: { id: string; scale?: number }) {
  const twin = hash(id) % 2 === 0;
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transformStyle: "preserve-3d", transform: `scale(${scale})` }}>
      <ContactShadow w={26} d={18} opacity={0.22} />
      <Box3D w={20} d={15} h={11} color="#c7c1e0" radius={5} topRadius={7} />
      {twin && (
        <div style={{ position: "absolute", left: 8, top: 3, width: 0, height: 0, transformStyle: "preserve-3d" }}>
          <Box3D w={11} d={9} h={7} color="#b3acd4" radius={3} topRadius={4} />
        </div>
      )}
    </div>
  );
}

/** A pond: flat water on the ground. Intentionally NOT volumetric — water lies
 * flat, so it stays parallel to the plane (the world tilt gives it its shape). */
export function Pond({ scale = 1 }: { scale?: number }) {
  return (
    <div
      aria-hidden="true"
      style={{
        position: "absolute",
        left: -23 * scale,
        top: -13 * scale,
        width: 46 * scale,
        height: 26 * scale,
        borderRadius: "50%",
        background: "radial-gradient(circle at 38% 32%, #b9f3ff, #6ecbe8 75%)",
        boxShadow: "inset 0 0 0 2px rgb(255 255 255 / 0.5), 0 0 10px rgb(110 203 232 / 0.4)",
      }}
    />
  );
}

/**
 * A cloud built from three puff volumes at different depths (translateZ) so it
 * occupies real 3D space and parallaxes against itself and the world as the
 * camera moves — not one flat sprite tipped toward the lens. Puffs are rounded
 * boxes; a soft blur keeps them cloud-like without killing the depth.
 */
export function Cloud3D({ scale = 1 }: { scale?: number }) {
  const puff = (dx: number, dz: number, w: number, d: number, h: number, o: number): React.CSSProperties => ({
    position: "absolute",
    left: dx - w / 2,
    top: -d / 2,
    width: w,
    height: h,
    borderRadius: 999,
    background: `rgb(255 255 255 / ${o})`,
    filter: "blur(1px)",
    transform: `translateZ(${dz}px)`,
    boxShadow: "0 8px 20px rgb(90 93 170 / 0.12)",
  });
  return (
    <div style={{ position: "absolute", left: 0, top: 0, width: 0, height: 0, transformStyle: "preserve-3d", transform: `scale(${scale})` }}>
      <div style={puff(-26, 0, 58, 30, 30, 0.72)} />
      <div style={puff(6, 22, 66, 34, 34, 0.82)} />
      <div style={puff(34, 10, 46, 26, 26, 0.7)} />
    </div>
  );
}
