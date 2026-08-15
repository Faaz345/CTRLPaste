"use client";

import { useMemo } from "react";
import * as THREE from "three";
import { ART, terrainHeightAt } from "@/lib/world3d";

/**
 * The village path network (ART.paths) — hand-authored routes connecting the
 * hub, landmarks, forest and shore so the island reads as an intentional
 * settlement. Three surfaces: a trodden dirt ribbon (flat strip following a
 * CatmullRom curve, terrain-projected so it never floats or sinks), stepping
 * stones (instanced flat pavers up the hill), and a small wooden bridge where a
 * route crosses the pond basin. Visual only — no raycast/coordinate changes.
 */

type Seg = (typeof ART.paths.segments)[number];

/** Sample a smooth curve through waypoints, projected onto the terrain surface
 *  (a hair above it so the path sits on the grass, not through it). */
function routePoints(via: readonly [number, number][], samples: number, lift: number): THREE.Vector3[] {
  const knots = via.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(knots, false, "catmullrom", 0.5);
  return curve.getPoints(Math.max(2, samples)).map((p) => new THREE.Vector3(p.x, terrainHeightAt(p.x, p.z) + lift, p.z));
}

/** Build a flat ribbon triangle strip along terrain-projected waypoints. */
function ribbonStrip(points: THREE.Vector3[], width: number): THREE.BufferGeometry {
  const verts: number[] = [];
  const cols: number[] = [];
  const inner = new THREE.Color(ART.paths.dirt);
  const outer = new THREE.Color(ART.paths.dirtEdge);
  const c = new THREE.Color();
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    let dir: THREE.Vector3;
    if (i < points.length - 1) dir = points[i + 1].clone().sub(p);
    else dir = p.clone().sub(points[i - 1]);
    dir.y = 0;
    if (dir.lengthSq() < 1e-6) dir.set(1, 0, 0);
    dir.normalize();
    const perp = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(width / 2);
    verts.push(p.x - perp.x, p.y, p.z - perp.z, p.x + perp.x, p.y, p.z + perp.z);
    // Centre-to-edge colour fade so the trail reads worn in the middle.
    const t = i / Math.max(1, points.length - 1);
    c.copy(inner).lerp(outer, 0.18 + (Math.sin(t * 9.4) * 0.5 + 0.5) * 0.25);
    cols.push(c.r, c.g, c.b, c.r, c.g, c.b);
  }
  const indices: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const a = i * 2, b = i * 2 + 1, cc = (i + 1) * 2, d = (i + 1) * 2 + 1;
    indices.push(a, b, d, a, d, cc);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(cols, 3));
  g.setIndex(indices);
  g.computeVertexNormals();
  return g;
}

/** A dirt ribbon segment. */
function DirtRibbon({ seg }: { seg: Extract<Seg, { type: "dirt" }> }) {
  const geo = useMemo(() => ribbonStrip(routePoints(seg.via, seg.samples, 0.045), ART.paths.width), [seg]);
  return (
    <mesh geometry={geo} receiveShadow>
      <meshStandardMaterial vertexColors roughness={0.95} metalness={0} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} />
    </mesh>
  );
}

/** Stepping stones along a route — flat instanced pavers, terrain-projected. */
function SteppingStones({ seg }: { seg: Extract<Seg, { type: "stepping" }> }) {
  const stones = useMemo(() => {
    const pts = routePoints(seg.via, seg.samples, 0.06);
    return pts.map((p, i) => ({ x: p.x, y: p.y, z: p.z, s: 0.34 + ((i * 53) % 7) / 18, r: ((i * 91) % 360) * (Math.PI / 180) }));
  }, [seg]);
  return (
    <group>
      {stones.map((s, i) => (
        <mesh key={i} position={[s.x, s.y, s.z]} scale={[s.s, 1, s.s * 0.85]} rotation={[-Math.PI / 2, 0, s.r]} receiveShadow castShadow>
          <cylinderGeometry args={[0.42, 0.46, 0.12, 10]} />
          <meshStandardMaterial color={ART.paths.stepping} roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

/** A small wooden bridge — a plank deck on posts + rope handrails, spanning a
 *  water crossing at a fixed height above the basin (NOT terrain-following). */
function Bridge({ seg }: { seg: Extract<Seg, { type: "bridge" }> }) {
  const { deck, posts, rails } = useMemo(() => {
    const pts = routePoints(seg.via, seg.samples, 0); // base route (height set per-piece below)
    const deckTop: THREE.Vector3[] = [];
    pts.forEach((p, i) => deckTop.push(new THREE.Vector3(p.x, 0.32 + Math.sin((i / pts.length) * Math.PI) * 0.06, p.z)));
    const posts: THREE.Vector3[] = [];
    const rails: THREE.Vector3[] = [];
    for (let i = 0; i < pts.length; i += 2) {
      const p = pts[i];
      let dir: THREE.Vector3;
      if (i < pts.length - 1) dir = pts[i + 1].clone().sub(p);
      else dir = p.clone().sub(pts[i - 1]);
      dir.y = 0; dir.normalize();
      const perp = new THREE.Vector3(-dir.z, 0, dir.x).multiplyScalar(0.5);
      posts.push(new THREE.Vector3(p.x - perp.x, 0.16, p.z - perp.z));
      posts.push(new THREE.Vector3(p.x + perp.x, 0.16, p.z + perp.z));
      rails.push(new THREE.Vector3(p.x - perp.x, 0.5, p.z - perp.z));
      rails.push(new THREE.Vector3(p.x + perp.x, 0.5, p.z + perp.z));
    }
    return { deck: deckTop, posts, rails };
  }, [seg]);
  const deckGeo = useMemo(() => ribbonStrip(deck, 1.05), [deck]);
  return (
    <group>
      {/* Plank deck. */}
      <mesh geometry={deckGeo} castShadow receiveShadow>
        <meshStandardMaterial color={ART.paths.wood} roughness={0.8} />
      </mesh>
      {/* Support posts down to the waterline. */}
      {posts.map((p, i) => (
        <mesh key={`p-${i}`} position={[p.x, p.y, p.z]} castShadow>
          <cylinderGeometry args={[0.06, 0.07, 0.7, 6]} />
          <meshStandardMaterial color={ART.paths.woodDark} roughness={0.9} />
        </mesh>
      ))}
      {/* Rail posts + a rope rail (thin cylinders between consecutive rail points). */}
      {rails.map((p, i) => (
        <mesh key={`r-${i}`} position={[p.x, 0.34, p.z]} castShadow>
          <cylinderGeometry args={[0.04, 0.04, 0.4, 6]} />
          <meshStandardMaterial color={ART.paths.woodDark} roughness={0.9} />
        </mesh>
      ))}
    </group>
  );
}

export function Paths() {
  return (
    <group>
      {ART.paths.segments.map((seg, i) => {
        if (seg.type === "dirt") return <DirtRibbon key={i} seg={seg} />;
        if (seg.type === "stepping") return <SteppingStones key={i} seg={seg} />;
        return <Bridge key={i} seg={seg} />;
      })}
    </group>
  );
}
