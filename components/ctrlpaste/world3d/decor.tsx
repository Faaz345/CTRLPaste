"use client";

import { useMemo, useRef, useLayoutEffect } from "react";
import { useFrame } from "@react-three/fiber";
import { Instances, Instance, Cloud, Clouds } from "@react-three/drei";
import * as THREE from "three";
import { AMBIENT_PARTICLES } from "@/lib/world";
import { worldToScene, ART, terrainHeightAt, POND_WATER_Y } from "@/lib/world3d";
import { buildScatter } from "@/lib/world3d-scatter";
import { ArtLayer } from "@/components/ctrlpaste/world3d/art-layer";
import { useNight } from "@/components/ctrlpaste/world3d/night-context";

/**
 * All ambient depth, composed from the hand-authored ART.zones (see
 * lib/world3d-scatter.ts): forest clumps, flower meadows, rocky pebble fields,
 * pond-side reeds + lily pads, stepping-stone paths, accent crystals — plus
 * drifting clouds and twinkle particles. One <Instances> draw call per species
 * keeps it cheap. NOTE: ponds are now the composed M4 terrain basins, not scatter.
 */

/** Low-poly forest: a mix of stacked-pine conifers and round-crowned oaks for a
 *  handcrafted, varied canopy (not one repeated shape). One draw call per layer. */
function Trees({ items }: { items: ReturnType<typeof buildScatter>["trees"] }) {
  const group = useRef<THREE.Group>(null);
  const foliage = ART.zones.treeFoliage;
  const sway = ART.life.sway.trees;
  // Split into pines (coniferous, even index) + oaks (round, odd index) → mixed.
  const { pines, oaks } = useMemo(() => {
    const pines: typeof items = [], oaks: typeof items = [];
    items.forEach((it, i) => (i % 2 === 0 ? pines : oaks).push(it));
    return { pines, oaks };
  }, [items]);
  useFrame(({ clock }) => {
    if (!group.current) return;
    const t = clock.elapsedTime * sway.speed + sway.phase;
    // Side-to-side sway (barely-there collective breeze)
    group.current.rotation.z = Math.sin(t) * sway.amp;
    // Vertical bobbing: superposition of two gentle sine waves for organic up/down motion
    const bobY = Math.sin(t * 0.7 + 1.2) * 0.02 + Math.sin(t * 1.3 + 2.1) * 0.015;
    group.current.position.y = bobY;
  });
  const pineLayer = (radius: number, height: number, y: number, ci: number) => (
    <Instances limit={Math.max(1, pines.length)} castShadow>
      <coneGeometry args={[radius, height, 8]} />
      <meshStandardMaterial roughness={0.78} flatShading />
      {pines.map((it, i) => (
        <Instance key={i} position={[it.x, terrainHeightAt(it.x, it.z) + y * it.scale, it.z]} scale={it.scale} rotation={[0, it.rot, 0]} color={foliage[(i + ci) % foliage.length]} />
      ))}
    </Instances>
  );
  const oakLayer = (radius: number, y: number, ci: number, ox = 0, oz = 0) => (
    <Instances limit={Math.max(1, oaks.length)} castShadow receiveShadow>
      <icosahedronGeometry args={[radius, 1]} />
      <meshStandardMaterial roughness={0.82} flatShading />
      {oaks.map((it, i) => (
        <Instance key={i} position={[it.x + ox * it.scale, terrainHeightAt(it.x, it.z) + y * it.scale, it.z + oz * it.scale]} scale={it.scale} rotation={[0, it.rot, 0]} color={foliage[(i + ci) % foliage.length]} />
      ))}
    </Instances>
  );
  return (
    <group ref={group}>
      {/* Trunks — every tree. Tapered + slightly tall so trees read as proper
       *  low-poly trees, not blobs on sticks. */}
      <Instances limit={items.length} castShadow receiveShadow>
        <cylinderGeometry args={[0.11, 0.2, 1.1, 6]} />
        <meshStandardMaterial color={ART.zones.treeTrunk} roughness={0.9} />
        {items.map((it, i) => (
          <Instance key={i} position={[it.x, terrainHeightAt(it.x, it.z) + 0.5 * it.scale, it.z]} scale={it.scale} rotation={[0, it.rot, 0]} />
        ))}
      </Instances>
      {/* Pine canopy — five overlapping tiers, wide → narrow and stacked tall,
       *  for a slimmer, taller conifer silhouette. */}
      {pineLayer(0.88, 1.1, 1.0, 0)}
      {pineLayer(0.68, 1.0, 1.65, 1)}
      {pineLayer(0.48, 0.95, 2.25, 2)}
      {pineLayer(0.34, 0.85, 2.75, 0)}
      {pineLayer(0.2, 0.7, 3.2, 1)}
      {/* Oak canopy — a round, fuller crown: two stacked blobs + two side lobes so
       *  the canopy is asymmetric and handcrafted, not a single sphere. */}
      {oakLayer(0.95, 1.5, 1)}
      {oakLayer(0.66, 2.0, 2)}
      {oakLayer(0.55, 1.7, 0, 0.42, 0.18)}
      {oakLayer(0.5, 1.6, 2, -0.38, -0.14)}
    </group>
  );
}

/** Bushes as little 3-blob clusters (one main + two offset satellites) so they
 *  read as handcrafted shrubs, not lone icosahedra. One draw call. */
function Bushes({ items }: { items: ReturnType<typeof buildScatter>["bushes"] }) {
  const blobs = useMemo(() => {
    const out: { x: number; y: number; z: number; s: number; rot: number }[] = [];
    items.forEach((it) => {
      const gy = terrainHeightAt(it.x, it.z);
      // Main blob base sits ON the surface (radius 0.5 → center at gy+0.5*scale);
      // the two satellites overlap it slightly higher so the cluster reads as a
      // shrub sitting on the grass, not sunk into it.
      out.push({ x: it.x, y: gy + 0.5 * it.scale, z: it.z, s: it.scale, rot: it.rot });
      out.push({ x: it.x + 0.32 * it.scale, y: gy + 0.46 * it.scale, z: it.z + 0.22 * it.scale, s: it.scale * 0.7, rot: it.rot + 1.1 });
      out.push({ x: it.x - 0.26 * it.scale, y: gy + 0.46 * it.scale, z: it.z - 0.18 * it.scale, s: it.scale * 0.6, rot: it.rot + 2.3 });
      out.push({ x: it.x + 0.05 * it.scale, y: gy + 0.4 * it.scale, z: it.z + 0.34 * it.scale, s: it.scale * 0.5, rot: it.rot + 3.6 });
      // A small crown blob on top rounds the shrub silhouette.
      out.push({ x: it.x - 0.1 * it.scale, y: gy + 0.72 * it.scale, z: it.z - 0.06 * it.scale, s: it.scale * 0.42, rot: it.rot + 4.9 });
    });
    return out;
  }, [items]);
  return (
    <Instances limit={Math.max(1, blobs.length)} castShadow receiveShadow>
      <icosahedronGeometry args={[0.5, 1]} />
      <meshStandardMaterial color={ART.zones.bush} roughness={0.85} flatShading />
      {blobs.map((b, i) => (
        <Instance key={i} position={[b.x, b.y, b.z]} scale={b.s} rotation={[0, b.rot, 0]} />
      ))}
    </Instances>
  );
}

/** Inland grass tuft clusters — small bladed clumps scattered across open meadow
 *  grass so the ground reads as handcrafted, not a bare green plane. One draw call. */
function GrassClumps({ items }: { items: { x: number; z: number; scale: number; rot: number }[] }) {
  // Each clump = a fan of 6 blades (thin cones, pivot at base).
  const blades = useMemo(() => {
    const out: { x: number; y: number; z: number; s: number; lean: number; tilt: number }[] = [];
    items.forEach((it) => {
      const gy = terrainHeightAt(it.x, it.z);
      for (let b = 0; b < 6; b++) {
        const ang = (b / 6) * Math.PI * 2 + it.rot;
        out.push({ x: it.x + Math.cos(ang) * 0.07, y: gy, z: it.z + Math.sin(ang) * 0.07, s: it.scale, lean: ang, tilt: 0.13 + (b % 2) * 0.09 + (b % 3) * 0.04 + (b % 5) * 0.02 });
      }
    });
    return out;
  }, [items]);
  const mesh = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const geom = useMemo(() => {
    const g = new THREE.ConeGeometry(0.045, 0.42, 4);
    g.translate(0, 0.21, 0);
    return g;
  }, []);
  useLayoutEffect(() => {
    if (!mesh.current) return;
    blades.forEach((b, i) => {
      dummy.position.set(b.x, b.y, b.z);
      dummy.rotation.set(Math.cos(b.lean) * b.tilt, b.lean, Math.sin(b.lean) * b.tilt);
      dummy.scale.setScalar(b.s);
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(i, dummy.matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
  }, [blades, dummy]);
  if (!blades.length) return null;
  return (
    <instancedMesh ref={mesh} args={[geom, undefined, blades.length]} castShadow>
      <meshStandardMaterial color={ART.zones.bush} roughness={0.85} flatShading />
    </instancedMesh>
  );
}

/** Rocky-zone pebbles — small instanced dodecahedra. */
function Pebbles({ items }: { items: ReturnType<typeof buildScatter>["pebbles"] }) {
  return (
    <Instances limit={Math.max(1, items.length)} castShadow receiveShadow>
      <dodecahedronGeometry args={[0.42, 0]} />
      <meshStandardMaterial color={ART.zones.pebble} roughness={0.9} flatShading />
      {items.map((it, i) => (
        <Instance key={i} position={[it.x, terrainHeightAt(it.x, it.z) + 0.42 * it.scale, it.z]} scale={it.scale} rotation={[it.rot, it.rot, 0]} />
      ))}
    </Instances>
  );
}

/** Meadow flowers — instanced stems + per-instance-colored blossom heads. */
function Flowers({ items }: { items: ReturnType<typeof buildScatter>["flowers"] }) {
  if (!items.length) return null;
  return (
    <group>
      {/* Stems. */}
      <Instances limit={items.length} castShadow>
        <cylinderGeometry args={[0.03, 0.04, 0.5, 5]} />
        <meshStandardMaterial color={ART.zones.flowerStem} roughness={0.8} />
        {items.map((it, i) => (
          <Instance key={i} position={[it.x, terrainHeightAt(it.x, it.z) + 0.25 * it.scale, it.z]} scale={it.scale} />
        ))}
      </Instances>
      {/* Blossom heads (per-instance color). */}
      <Instances limit={items.length} castShadow>
        <sphereGeometry args={[0.12, 8, 6]} />
        <meshStandardMaterial roughness={0.6} />
        {items.map((it, i) => (
          <Instance key={i} position={[it.x, terrainHeightAt(it.x, it.z) + 0.52 * it.scale, it.z]} scale={it.scale} color={it.color} />
        ))}
      </Instances>
      {/* Golden centres — a tiny warm dot so blooms read as flowers, not spheres. */}
      <Instances limit={items.length}>
        <sphereGeometry args={[0.055, 6, 5]} />
        <meshStandardMaterial color="#ffd166" roughness={0.6} />
        {items.map((it, i) => (
          <Instance key={i} position={[it.x, terrainHeightAt(it.x, it.z) + 0.57 * it.scale, it.z]} scale={it.scale} />
        ))}
      </Instances>
    </group>
  );
}

/** Pond-side reeds — thin instanced cones that sway from their BASE, each with
 *  its own phase so the cluster ripples softly instead of moving as one block.
 *  Manual InstancedMesh (1 draw call); geometry is translated so the pivot is the
 *  base, and only ~12 matrices update per frame. */
function Reeds({ items }: { items: ReturnType<typeof buildScatter>["reeds"] }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const geom = useMemo(() => {
    const g = new THREE.ConeGeometry(0.06, 0.9, 5);
    g.translate(0, 0.45, 0); // move origin to the base so sway hinges at the ground
    return g;
  }, []);
  const phases = useMemo(() => items.map((_, i) => (i * 2.399) % (Math.PI * 2)), [items]);
  useFrame(({ clock }) => {
    if (!mesh.current || !items.length) return;
    const t = clock.elapsedTime;
    const { amp, speed } = ART.life.sway.reeds;
    items.forEach((it, i) => {
      const s = Math.sin(t * speed + phases[i]) * amp;
      // Sit on the pond rim terrain (terrainHeightAt flattens to ~0 at the rim via
      // the pond fade) so reeds grow from the bank, not sunk to the slab base.
      dummy.position.set(it.x, terrainHeightAt(it.x, it.z), it.z);
      dummy.rotation.set(s * 0.5, it.rot, s); // gentle lean about the base
      dummy.scale.setScalar(it.scale);
      dummy.updateMatrix();
      mesh.current!.setMatrixAt(i, dummy.matrix);
    });
    mesh.current.instanceMatrix.needsUpdate = true;
  });
  if (!items.length) return null;
  return (
    <instancedMesh ref={mesh} args={[geom, undefined, items.length]} castShadow>
      <meshStandardMaterial color={ART.zones.reed} roughness={0.8} />
    </instancedMesh>
  );
}

/** Lily pads floating on the composed pond — flat instanced discs. */
function LilyPads({ items }: { items: ReturnType<typeof buildScatter>["lilypads"] }) {
  if (!items.length) return null;
  return (
    <Instances limit={items.length} receiveShadow>
      <circleGeometry args={[0.28, 12]} />
      <meshStandardMaterial color={ART.zones.lilypad} roughness={0.6} side={THREE.DoubleSide} />
      {items.map((it, i) => (
        <Instance key={i} position={[it.x, POND_WATER_Y + 0.01, it.z]} scale={it.scale} rotation={[-Math.PI / 2, 0, it.rot]} />
      ))}
    </Instances>
  );
}

/** Decorative stepping-stone paths — varied sizes, rotations and slight height
 *  offsets for a natural hand-laid appearance, with mossy under-rims and
 *  irregular spacing so they read as worn walking paths, not perfect tiles. */
function PathStones({ items }: { items: ReturnType<typeof buildScatter>["pathStones"] }) {
  if (!items.length) return null;
  return (
    <group>
      {/* Moss under-rim — a hair wider, darker green, hugging the ground. */}
      <Instances limit={items.length} receiveShadow>
        <cylinderGeometry args={[0.32, 0.34, 0.1, 12]} />
        <meshStandardMaterial color={ART.zones.bush} roughness={0.9} />
        {items.map((it, i) => {
          // Varied moss base: slightly irregular scaling for natural look
          const mossScale = 1.18 + (i % 3) * 0.08;
          return (
            <Instance key={i} position={[it.x, terrainHeightAt(it.x, it.z) + 0.02, it.z]} scale={[mossScale, 0.5, mossScale * 0.95]} rotation={[0, it.rot + 0.5 + (i % 4) * 0.15, 0]} />
          );
        })}
      </Instances>
      {/* The pavers themselves — varied in size, rotation and slight height for realism. */}
      <Instances limit={items.length} receiveShadow>
        <cylinderGeometry args={[0.32, 0.34, 0.1, 12]} />
        <meshStandardMaterial color={ART.zones.pathStone} roughness={0.85} />
        {items.map((it, i) => {
          // Natural variation: size wobble, slight tilt, height offset
          const sizeVar = 0.92 + (i % 5) * 0.04; // 0.92 to 1.08
          const heightVar = ((i % 3) - 1) * 0.015; // -0.015 to +0.015
          const rotVar = it.rot + (i % 7) * 0.22; // irregular rotation
          return (
            <Instance key={i} position={[it.x, terrainHeightAt(it.x, it.z) + 0.06 + heightVar, it.z]} scale={[sizeVar, 1, sizeVar * 0.82]} rotation={[0.02 * ((i % 3) - 1), 0.03 * ((i % 4) - 2), rotVar]} />
          );
        })}
      </Instances>
    </group>
  );
}

/** Accent crystals scattered in the rocky zones — bob + spin for sparkle. */
function Crystals({ items }: { items: ReturnType<typeof buildScatter>["crystals"] }) {
  const ref = useRef<THREE.Group>(null);
  // Ground base per crystal so they sit on the rock formation's terrain, not a
  // fixed height that floats when the ground is elevated.
  const bases = useMemo(() => items.map((it) => terrainHeightAt(it.x, it.z) + 0.3), [items]);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.children.forEach((c, i) => {
      c.rotation.y = clock.elapsedTime * 0.5 + i;
      c.position.y = bases[i] + Math.sin(clock.elapsedTime * 1.5 + i) * 0.08;
    });
  });
  return (
    <group ref={ref}>
      {items.map((it, i) => (
        <mesh key={i} position={[it.x, bases[i], it.z]} scale={it.scale} castShadow>
          <octahedronGeometry args={[0.22, 0]} />
          <meshStandardMaterial color="#c7a3ff" emissive="#7C5CFF" emissiveIntensity={0.4} roughness={0.2} metalness={0.3} />
        </mesh>
      ))}
    </group>
  );
}

/** Soft cloud volumes spread across the WHOLE world (land + water), at several
 *  heights/sizes/speeds. Each drifts along +x and wraps once it leaves the far
 *  edge, so clouds continuously enter and leave. Deterministic placement (index
 *  hashing) so it never shifts between renders. */
function SkyClouds() {
  const cfg = ART.clouds;
  const night = useNight();
  const refs = useRef<THREE.Group[]>([]);
  // Deterministic per-cloud layout: spread in x/z, varied height/size/speed.
  const clouds = useMemo(() => {
    const [sMin, sMax] = cfg.sizeRange;
    const [vMin, vMax] = cfg.speedRange;
    return Array.from({ length: cfg.count }, (_, i) => {
      const hx = ((i * 2654435761) % 10000) / 10000; // hashed 0..1
      const hz = ((i * 40503) % 10000) / 10000;
      const hs = ((i * 2246822519) % 10000) / 10000;
      const hv = ((i * 3266489917) % 10000) / 10000;
      return {
        x: (hx * 2 - 1) * cfg.span,
        z: (hz * 2 - 1) * cfg.span,
        y: cfg.heights[i % cfg.heights.length],
        size: sMin + hs * (sMax - sMin),
        speed: vMin + hv * (vMax - vMin),
        seed: i + 1,
        tinted: i % 3 === 0,
      };
    });
  }, [cfg]);

  useFrame((_, delta) => {
    clouds.forEach((c, i) => {
      const g = refs.current[i];
      if (!g) return;
      let x = g.position.x + c.speed * delta;
      if (x > cfg.span) x -= cfg.span * 2; // wrap back to the far edge
      g.position.x = x;
    });
  });

  // Clouds are unlit (MeshBasicMaterial) so they don't respond to the day/night
  // lighting rig — swap their baked colour + opacity to a dim moonlit tone at night.
  const opacity = night ? cfg.nightOpacity : cfg.opacity;
  const bodyColor = night ? cfg.nightColor : cfg.color;
  const tintColor = night ? cfg.nightTint : cfg.tint;

  return (
    <Clouds material={THREE.MeshBasicMaterial}>
      {clouds.map((c, i) => (
        <group key={i} ref={(el) => { if (el) refs.current[i] = el; }} position={[c.x, c.y, c.z]}>
          <Cloud seed={c.seed} segments={16} bounds={[c.size, 2, c.size * 0.7]} volume={c.size * 0.6} color={c.tinted ? tintColor : bodyColor} opacity={opacity} />
        </group>
      ))}
    </Clouds>
  );
}

/** Faint pollen motes drifting over the platform with per-mote depth variation —
 *  slower/smaller motes read as "far", so the drift has real depth rather than a
 *  single flat sheet. One Points draw call; additive + soft. */
function Pollen() {
  const ref = useRef<THREE.Points>(null);
  const cfg = ART.life.pollen;
  const { geometry, material, seeds } = useMemo(() => {
    const n = cfg.count;
    const positions = new Float32Array(n * 3);
    const seeds = new Float32Array(n);
    // Reuse the authored particle scatter for stable XZ anchors.
    AMBIENT_PARTICLES.slice(0, n).forEach((p, i) => {
      const v = worldToScene(p.x, p.y, 0);
      positions[i * 3] = v.x;
      positions[i * 3 + 1] = 0.8 + (i % 6) * 0.55; // layered heights = depth
      positions[i * 3 + 2] = v.z;
      seeds[i] = (i * 1.618) % (Math.PI * 2);
    });
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    const mat = new THREE.PointsMaterial({ color: cfg.color, size: cfg.size, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true });
    return { geometry: geo, material: mat, seeds };
  }, [cfg.color, cfg.count, cfg.size]);
  const base = useMemo(() => geometry.getAttribute("position").array.slice() as Float32Array, [geometry]);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const t = clock.elapsedTime;
    const pos = geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i];
      // Depth factor: alternating motes drift slower/less (further away).
      const depth = 0.5 + (i % 3) * 0.28;
      pos.setX(i, base[i * 3] + Math.sin(t * cfg.drift * depth + s) * 0.4 * depth);
      pos.setY(i, base[i * 3 + 1] + Math.sin(t * cfg.rise * depth + s * 1.7) * 0.3);
      pos.setZ(i, base[i * 3 + 2] + Math.cos(t * cfg.drift * depth * 0.7 + s) * 0.35 * depth);
    }
    pos.needsUpdate = true;
  });
  return <points ref={ref} geometry={geometry} material={material} />;
}

export function Decor() {
  const s = useMemo(() => buildScatter(), []);
  return (
    <group>
      <Trees items={s.trees} />
      <Bushes items={s.bushes} />
      <Pebbles items={s.pebbles} />
      <Flowers items={s.flowers} />
      <Reeds items={s.reeds} />
      <LilyPads items={s.lilypads} />
      <PathStones items={s.pathStones} />
      <Crystals items={s.crystals} />
      <GrassClumps items={s.grassClumps} />
      {/* Clouds pull a texture from a remote CDN (drei) → can suspend/fail. Isolated
       *  so a failed fetch drops only the clouds, never the whole WebGL renderer. */}
      <ArtLayer>
        <SkyClouds />
      </ArtLayer>
      <Pollen />
    </group>
  );
}
