"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ART, terrainHeightAt } from "@/lib/world3d";
import { useNight } from "@/components/ctrlpaste/world3d/night-context";

/**
 * Five handcrafted landmarks — the world's memorable beacons. Each has a unique
 * silhouette, height, colour balance, and function so users navigate by them
 * ("by the windmill", "near the crystal spire") without labels. Built entirely
 * from existing primitives; placed (via ART.landmarks) on different sides so at
 * least one anchors every camera angle, each complementing its zone and well
 * clear of the central gathering space. Every one is projected onto the real
 * terrain via terrainHeightAt so it sits on its hill/ground instead of sinking
 * through the island mesh. Nothing interactive — no raycast changes.
 */

/** Local terrain rise relative to a landmark's base point — lets companion
 *  props sit on the REAL ground around the landmark, not on its base height. */
function rel(cx: number, cz: number, gy: number, dx: number, dz: number): number {
  return terrainHeightAt(cx + dx, cz + dz) - gy;
}

/** Crystal Spire — a tall glowing shard cluster on the hero backdrop hill. */
function CrystalSpire() {
  const c = ART.landmarks.crystalSpire;
  const gy = terrainHeightAt(c.pos[0], c.pos[1]);
  const g = useRef<THREE.Group>(null);
  const mat = useRef<THREE.MeshStandardMaterial>(null);
  const night = useNight();
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (g.current) g.current.position.y = Math.sin(t * 0.6) * 0.12;
    // Brighter, more alive glow at night; gentle by day.
    const base = night ? 1.4 : 0.6;
    if (mat.current) mat.current.emissiveIntensity = base + Math.sin(t * 1.4) * 0.25;
  });
  return (
    <group position={[c.pos[0], gy, c.pos[1]]}>
      <group ref={g}>
        {/* Central shard. */}
        <mesh position={[0, c.height / 2, 0]} castShadow>
          <coneGeometry args={[0.9, c.height, 6]} />
          <meshStandardMaterial ref={mat} color={c.color} emissive={c.glow} emissiveIntensity={0.6} roughness={0.15} metalness={0.4} flatShading />
        </mesh>
        {/* Two offset side shards for a cluster silhouette. */}
        <mesh position={[0.9, c.height * 0.32, 0.3]} rotation={[0, 0, -0.25]} castShadow>
          <coneGeometry args={[0.5, c.height * 0.62, 6]} />
          <meshStandardMaterial color={c.color} emissive={c.glow} emissiveIntensity={0.5} roughness={0.15} metalness={0.4} flatShading />
        </mesh>
        <mesh position={[-0.8, c.height * 0.26, -0.2]} rotation={[0, 0, 0.3]} castShadow>
          <coneGeometry args={[0.42, c.height * 0.5, 6]} />
          <meshStandardMaterial color={c.color} emissive={c.glow} emissiveIntensity={0.5} roughness={0.15} metalness={0.4} flatShading />
        </mesh>
      </group>
      {/* Rocky outcrop base — a fractured cluster sitting ON the hill surface
       *  (flattened so it reads as a crag the spire rises from, not a buried boulder). */}
      <mesh position={[0, 0.6, 0]} scale={[1.2, 0.6, 1.2]} castShadow receiveShadow>
        <dodecahedronGeometry args={[1.0, 0]} />
        <meshStandardMaterial color={ART.terrain.rockDeep} roughness={0.95} flatShading />
      </mesh>
      <mesh position={[1.0, 0.5, 0.3]} scale={0.5} castShadow receiveShadow>
        <icosahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color={ART.terrain.rock} roughness={0.95} flatShading />
      </mesh>
      <mesh position={[-0.9, 0.55, -0.35]} scale={0.42} castShadow receiveShadow>
        <icosahedronGeometry args={[1, 0]} />
        <meshStandardMaterial color={ART.terrain.rockDeep} roughness={0.95} flatShading />
      </mesh>
      {/* Baby shards sprouting around the crag — the formation still growing.
       *  Each samples the ground around the base so none float or sink. */}
      {([[1.7, 0.9], [-1.5, 1.25], [0.6, -1.6]] as [number, number][]).map(([dx, dz], i) => (
        <mesh key={`shard-${i}`} position={[dx, rel(c.pos[0], c.pos[1], gy, dx, dz) + 0.18, dz]} rotation={[0.2 * (i - 1), i * 1.7, 0.15]} castShadow>
          <coneGeometry args={[0.14, 0.42, 5]} />
          <meshStandardMaterial color={c.color} emissive={c.glow} emissiveIntensity={0.35} roughness={0.2} metalness={0.3} flatShading />
        </mesh>
      ))}
    </group>
  );
}

/** Windmill — a tapered tower + pitched cap + four turning sail blades on a stone plinth. */
function Windmill() {
  const c = ART.landmarks.windmill;
  const gy = terrainHeightAt(c.pos[0], c.pos[1]);
  const blades = useRef<THREE.Group>(null);
  useFrame((_, delta) => {
    if (blades.current) blades.current.rotation.z += delta * c.spinSpeed;
  });
  const h = c.height;
  return (
    <group position={[c.pos[0], gy, c.pos[1]]}>
      {/* Stone plinth the tower rises from. */}
      <mesh position={[0, 0.25, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[1.5, 1.8, 0.5, 18]} />
        <meshStandardMaterial color={ART.terrain.rock} roughness={0.95} flatShading />
      </mesh>
      <group position={[0, 0.5, 0]}>
        {/* Tapered stone tower. */}
        <mesh position={[0, h / 2, 0]} castShadow receiveShadow>
          <cylinderGeometry args={[0.7, 1.1, h, 18]} />
          <meshStandardMaterial color={c.wood} roughness={0.85} />
        </mesh>
        {/* Small door. */}
        <mesh position={[0, 0.55, 0.92]}>
          <boxGeometry args={[0.5, 0.9, 0.08]} />
          <meshStandardMaterial color={c.roof} roughness={0.7} />
        </mesh>
        {/* Conical cap. */}
        <mesh position={[0, h + 0.5, 0]} castShadow>
          <coneGeometry args={[1.0, 1.2, 18]} />
          <meshStandardMaterial color={c.roof} roughness={0.6} />
        </mesh>
        {/* Blade assembly, mounted on the front face. */}
        <group ref={blades} position={[0, h * 0.82, 1.05]}>
          <mesh castShadow rotation={[Math.PI / 2, 0, 0]}>
            <cylinderGeometry args={[0.14, 0.14, 0.3, 10]} />
            <meshStandardMaterial color={c.roof} roughness={0.6} />
          </mesh>
          {[0, 1, 2, 3].map((i) => (
            <group key={i} rotation={[0, 0, (i * Math.PI) / 2]}>
              <mesh position={[0, 1.3, 0.05]} castShadow>
                <boxGeometry args={[0.35, 2.4, 0.06]} />
                <meshStandardMaterial color={c.blade} roughness={0.7} side={THREE.DoubleSide} />
              </mesh>
            </group>
          ))}
        </group>
      </group>
      {/* Working-mill dressing — grain sacks + a crate staged on the plinth by
       *  the door, so the mill reads as in use, not a monument. */}
      <mesh position={[0.78, 0.7, 1.18]} scale={[1, 0.85, 1]} castShadow>
        <sphereGeometry args={[0.24, 8, 6]} />
        <meshStandardMaterial color="#d8c9a3" roughness={0.9} flatShading />
      </mesh>
      <mesh position={[1.12, 0.66, 0.88]} scale={[1, 0.85, 1]} castShadow>
        <sphereGeometry args={[0.2, 8, 6]} />
        <meshStandardMaterial color="#cdbd97" roughness={0.9} flatShading />
      </mesh>
      <mesh position={[-0.9, 0.68, 0.95]} rotation={[0, 0.5, 0]} castShadow>
        <boxGeometry args={[0.36, 0.36, 0.36]} />
        <meshStandardMaterial color={c.wood} roughness={0.85} flatShading />
      </mesh>
    </group>
  );
}

/** Lighthouse — a striped tapered tower with a glowing rotating beacon whose
 *  beam is a REAL sweeping spot light (illuminates land + water + props) plus a
 *  soft additive volumetric shaft that fades with distance. */
function Lighthouse() {
  const c = ART.landmarks.lighthouse;
  const gy = terrainHeightAt(c.pos[0], c.pos[1]);
  const beacon = useRef<THREE.Group>(null);
  const lamp = useRef<THREE.MeshStandardMaterial>(null);
  const spot = useRef<THREE.SpotLight>(null);
  const pool = useRef<THREE.Mesh>(null);
  const beamMats = useRef<THREE.ShaderMaterial[]>([]);
  const night = useNight();
  // The spot's target orbits with the beacon so the illuminated cone sweeps.
  const spotTarget = useMemo(() => new THREE.Object3D(), []);
  const len = c.beamLength;
  const wide = Math.tan(c.beamAngle) * len;
  const pitch = c.beamTilt;
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    // Beam only sweeps at night; by day the lamp sits dim (glass, not lit).
    if (beacon.current) beacon.current.rotation.y = night ? t * c.beaconSpeed : 0;
    if (lamp.current) lamp.current.emissiveIntensity = night ? 1.6 + Math.sin(t * 3) * 0.4 : 0.15;
    // Real sweeping spot — gently breathes so it feels alive, not mechanical.
    if (spot.current) spot.current.intensity = night ? c.beamIntensity * (0.85 + 0.15 * Math.sin(t * 1.5)) : 0;
    // Light splash re-projected onto the SURFACE the beam lands on (terrain)
    // — same yaw math as the cone, so the ground genuinely catches the sweep
    // the sweep instead of a disc floating mid-air along the beam.
    if (pool.current) {
      const yaw = t * c.beaconSpeed;
      const dy = h + 0.95; // lamp height above terrain base
      const reach = Math.min(c.beamDistance, dy / Math.tan(c.beamTilt));
      const px = Math.cos(yaw) * reach;
      const pz = -Math.sin(yaw) * reach;
      const gyAt = terrainHeightAt(c.pos[0] + px, c.pos[1] + pz);
      pool.current.position.set(px, gyAt - gy + 0.06, pz);
      pool.current.scale.setScalar(1 + (reach / c.beamDistance) * 0.6);
    }
    // Drive the volumetric shaft shaders' shimmer/god-ray time.
    for (const m of beamMats.current) if (m) (m.uniforms.uTime as { value: number }).value = t;
  });
  const h = c.height;
  return (
    <group position={[c.pos[0], gy, c.pos[1]]}>
      {/* Base rock. */}
      <mesh position={[0, 0.25, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[1.3, 1.5, 0.5, 20]} />
        <meshStandardMaterial color={ART.terrain.rock} roughness={0.9} flatShading />
      </mesh>
      {/* White body. */}
      <mesh position={[0, h / 2 + 0.4, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.6, 0.95, h, 20]} />
        <meshStandardMaterial color={c.body} roughness={0.55} />
      </mesh>
      {/* Two red stripes (thin rings around the body). */}
      {[0.32, 0.66].map((f) => (
        <mesh key={f} position={[0, 0.4 + h * f, 0]} castShadow>
          <cylinderGeometry args={[0.6 + 0.35 * (1 - f) + 0.02, 0.6 + 0.35 * (1 - f) + 0.02, h * 0.12, 20]} />
          <meshStandardMaterial color={c.stripe} roughness={0.5} />
        </mesh>
      ))}
      {/* Lantern gallery. */}
      <mesh position={[0, h + 0.55, 0]} castShadow>
        <cylinderGeometry args={[0.75, 0.75, 0.2, 20]} />
        <meshStandardMaterial color="#4a3a6e" roughness={0.6} />
      </mesh>
      {/* Gallery railing — a top rail ring + posts. */}
      <group position={[0, h + 0.78, 0]}>
        <mesh castShadow>
          <torusGeometry args={[0.72, 0.04, 8, 24]} />
          <meshStandardMaterial color="#4a3a6e" roughness={0.6} />
        </mesh>
        {Array.from({ length: 8 }, (_, i) => {
          const a = (i / 8) * Math.PI * 2;
          return (
            <mesh key={i} position={[Math.cos(a) * 0.72, -0.12, Math.sin(a) * 0.72]} castShadow>
              <cylinderGeometry args={[0.03, 0.03, 0.42, 6]} />
              <meshStandardMaterial color="#4a3a6e" roughness={0.6} />
            </mesh>
          );
        })}
      </group>
      {/* Beacon — lamp + sweeping real spot + a layered volumetric shaft (bright
       *  inner core + soft outer halo) + a lamp glow, all rotating together so the
       *  cone genuinely sweeps land and water. Soft axial + radial falloff, god-ray
       *  bands and shimmer → cinematic, not a flat cone. */}
      <group ref={beacon} position={[0, h + 0.95, 0]}>
        {/* Lamp sphere (the light source). */}
        <mesh>
          <sphereGeometry args={[0.4, 16, 12]} />
          <meshStandardMaterial ref={lamp} color={c.lamp} emissive={c.lamp} emissiveIntensity={1.2} toneMapped={false} />
        </mesh>
        {/* Soft additive halo hugging the lamp — a glowing bloom at the source. */}
        <mesh visible={night}>
          <sphereGeometry args={[0.9, 16, 12]} />
          <meshBasicMaterial color={c.lamp} transparent opacity={night ? 0.22 : 0} blending={THREE.AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
        {/* Spot target orbits with the beacon → the real light sweeps land + water. */}
        <primitive object={spotTarget} position={[Math.cos(pitch) * c.beamDistance, -Math.sin(pitch) * c.beamDistance, 0]} />
        <spotLight
          ref={spot}
          target={spotTarget}
          angle={c.beamAngle}
          penumbra={c.beamPenumbra}
          distance={c.beamDistance}
          decay={c.beamDecay}
          intensity={night ? c.beamIntensity : 0}
          color={c.lamp}
        />
        {/* Volumetric shaft — two additive cones (bright narrow core + wide faint
         *  halo) for soft edges, with axial atmospheric falloff, god-ray bands and
         *  a slow shimmer. Both fade with distance so the beam reads as light
         *  scattering through air, not a solid cone. View-dependent edge fade
         *  (normal·eye) melts the cone silhouette so there are no hard edges. */}
        {[
          { rad: wide * 0.6, op: c.beamOpacity * 1.15, bands: 3 },
          { rad: wide * 1.35, op: c.beamOpacity * 0.42, bands: 5 },
        ].map((layer, li) => (
          <mesh key={li} position={[Math.cos(pitch) * len / 2, -Math.sin(pitch) * len / 2, 0]} rotation={[0, 0, -Math.PI / 2 - pitch]} visible={night}>
            <cylinderGeometry args={[layer.rad, 0, len, 24, 1, true]} />
            <shaderMaterial
              ref={(m) => { if (m) beamMats.current[li] = m; }}
              transparent
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              side={THREE.DoubleSide}
              depthFunc={THREE.AlwaysDepth}
              uniforms={{
                uColor: { value: new THREE.Color(c.lamp) },
                uOpacity: { value: layer.op },
                uTime: { value: 0 },
                uBands: { value: layer.bands },
              }}
              vertexShader="varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }"
              fragmentShader="uniform vec3 uColor; uniform float uOpacity; uniform float uTime; uniform float uBands; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float ax = vUv.y; float axial = smoothstep(0.0, 0.14, ax) * (1.0 - smoothstep(0.35, 1.0, ax)); float bands = 0.8 + 0.2 * sin(vUv.x * 6.2831 * uBands + uTime * 1.8); float shimmer = 0.9 + 0.1 * sin(uTime * 2.5 + ax * 9.0); float edge = smoothstep(0.0, 0.55, abs(dot(normalize(vN), normalize(vV)))); gl_FragColor = vec4(uColor, axial * bands * shimmer * edge * uOpacity); }"
            />
          </mesh>
        ))}
      </group>
      {/* Light splash — re-projected every frame onto the terrain surface
       *  where the beam lands (see useFrame above), sweeping with the cone. */}
      <mesh ref={pool} rotation={[-Math.PI / 2, 0, 0]} visible={night}>
        <circleGeometry args={[wide * 0.9, 28]} />
        <shaderMaterial
          ref={(m) => { if (m) beamMats.current[2] = m; }}
          transparent
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          uniforms={{
            uColor: { value: new THREE.Color(c.lamp) },
            uOpacity: { value: c.beamOpacity * 0.9 },
            uTime: { value: 0 },
            uBands: { value: 0 },
          }}
          vertexShader="varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ vUv = uv; vN = normalize(normalMatrix * normal); vec4 mv = modelViewMatrix * vec4(position, 1.0); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }"
          fragmentShader="uniform vec3 uColor; uniform float uOpacity; uniform float uTime; uniform float uBands; varying vec2 vUv; varying vec3 vN; varying vec3 vV; void main(){ float r = length(vUv - 0.5) * 2.0; float pool = (1.0 - smoothstep(0.15, 1.0, r)) * (0.85 + 0.15 * sin(uTime * 2.0)); gl_FragColor = vec4(uColor, pool * uOpacity); }"
        />
      </mesh>
      {/* Cap. */}
      <mesh position={[0, h + 1.5, 0]} castShadow>
        <coneGeometry args={[0.6, 0.7, 16]} />
        <meshStandardMaterial color={c.stripe} roughness={0.5} />
      </mesh>
      {/* Keeper's stores — a barrel + crate on the rock ledge by the tower. */}
      <mesh position={[0.95, 0.68, 0.5]} castShadow>
        <cylinderGeometry args={[0.16, 0.14, 0.36, 8]} />
        <meshStandardMaterial color="#8a5a3a" roughness={0.85} />
      </mesh>
      <mesh position={[0.55, 0.62, 0.95]} rotation={[0, 0.6, 0]} castShadow>
        <boxGeometry args={[0.3, 0.3, 0.3]} />
        <meshStandardMaterial color="#b98a63" roughness={0.85} flatShading />
      </mesh>
    </group>
  );
}

/** Stone Arch — a front-left gateway (two pillars + a curved lintel + fallen stones). */
function StoneArch() {
  const c = ART.landmarks.stoneArch;
  const gy = terrainHeightAt(c.pos[0], c.pos[1]);
  const h = c.height;
  const span = 2.4;
  return (
    <group position={[c.pos[0], gy, c.pos[1]]} rotation={[0, Math.PI * 0.15, 0]}>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * span) / 2, h * 0.42, 0]} castShadow receiveShadow>
          <boxGeometry args={[0.7, h * 0.85, 0.7]} />
          <meshStandardMaterial color={c.stone} roughness={0.9} flatShading />
        </mesh>
      ))}
      {/* Curved top via a half torus. */}
      <mesh position={[0, h * 0.82, 0]} rotation={[Math.PI / 2, 0, 0]} castShadow>
        <torusGeometry args={[span / 2, 0.36, 12, 24, Math.PI]} />
        <meshStandardMaterial color={c.stone} roughness={0.9} flatShading />
      </mesh>
      {/* Keystone. */}
      <mesh position={[0, h * 0.82 + span / 2, 0]} castShadow>
        <dodecahedronGeometry args={[0.42, 0]} />
        <meshStandardMaterial color={c.stone} roughness={0.9} flatShading />
      </mesh>
      {/* Fallen stones at the base for a weathered, inhabited feel — resting ON the ground. */}
      <mesh position={[1.5, 0.42, 0.55]} rotation={[0.3, 0.6, 0.4]} castShadow receiveShadow>
        <dodecahedronGeometry args={[0.42, 0]} />
        <meshStandardMaterial color={c.stone} roughness={0.95} flatShading />
      </mesh>
      <mesh position={[-1.7, 0.34, -0.35]} rotation={[0.2, 1.1, 0.3]} castShadow receiveShadow>
        <dodecahedronGeometry args={[0.34, 0]} />
        <meshStandardMaterial color={c.stone} roughness={0.95} flatShading />
      </mesh>
      {/* Moss creeping over the footings — the arch has been here a while. */}
      <mesh position={[span / 2 - 0.15, 0.08, 0.45]} scale={[1.3, 0.35, 1.1]} receiveShadow>
        <icosahedronGeometry args={[0.5, 1]} />
        <meshStandardMaterial color={ART.terrain.grassDeep} roughness={0.9} flatShading />
      </mesh>
      <mesh position={[-span / 2 + 0.2, 0.06, -0.4]} scale={[1.1, 0.3, 1.2]} receiveShadow>
        <icosahedronGeometry args={[0.45, 1]} />
        <meshStandardMaterial color={ART.terrain.grassMid} roughness={0.9} flatShading />
      </mesh>
    </group>
  );
}

/** Standing Stones — a low mystic ring of leaning monoliths in the rocky corner. */
function StandingStones() {
  const c = ART.landmarks.standingStones;
  const gy = terrainHeightAt(c.pos[0], c.pos[1]);
  const stones = Array.from({ length: c.count }, (_, i) => {
    const a = (i / c.count) * Math.PI * 2;
    return {
      x: Math.cos(a) * c.ringRadius,
      z: Math.sin(a) * c.ringRadius,
      rot: a,
      h: c.height * (0.7 + ((i * 37) % 10) / 30), // deterministic per-index variation
      lean: (((i * 53) % 10) / 10 - 0.5) * 0.2,
    };
  });
  return (
    <group position={[c.pos[0], gy, c.pos[1]]}>
      {stones.map((s, i) => (
        <mesh key={i} position={[s.x, s.h / 2, s.z]} rotation={[s.lean, s.rot, s.lean]} castShadow receiveShadow>
          <boxGeometry args={[0.55, s.h, 0.32]} />
          <meshStandardMaterial color={c.stone} roughness={0.95} flatShading />
        </mesh>
      ))}
      {/* Flat central altar stone. */}
      <mesh position={[0, 0.15, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.7, 0.8, 0.3, 12]} />
        <meshStandardMaterial color={c.stone} roughness={0.95} flatShading />
      </mesh>
      {/* A toppled monolith outside the ring — the circle has a history. */}
      <mesh position={[c.ringRadius + 0.9, 0.24, 0.4]} rotation={[0, 0.4, Math.PI / 2 - 0.12]} castShadow receiveShadow>
        <boxGeometry args={[0.5, c.height * 0.8, 0.3]} />
        <meshStandardMaterial color={c.stone} roughness={0.95} flatShading />
      </mesh>
      {/* Rubble chipped from the fallen stone. */}
      <mesh position={[c.ringRadius + 0.4, 0.12, 1.15]} rotation={[0.3, 0.8, 0.2]} castShadow receiveShadow>
        <dodecahedronGeometry args={[0.28, 0]} />
        <meshStandardMaterial color={c.stone} roughness={0.95} flatShading />
      </mesh>
    </group>
  );
}

export function Landmarks() {
  return (
    <group>
      <CrystalSpire />
      <Windmill />
      <Lighthouse />
      <StoneArch />
      <StandingStones />
    </group>
  );
}
