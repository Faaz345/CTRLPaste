"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ART, POND_WATER_Y } from "@/lib/world3d";

/**
 * Ambient flyers + pond ripples — the few things that actually move. Design rule:
 * calm, slow, believable looping paths (NOT random jitter), asynchronous phases so
 * no two peak together. Butterflies trace flat figure-8s over the meadows; birds
 * circle wide/high/slow; pond rings expand and fade softly. Everything is small
 * and additive — no new render passes, a handful of tiny meshes total.
 */

/** Meadow anchors reused so butterflies hover where the flowers are. */
const MEADOW_CENTERS = ART.zones.meadows.map((m) => m.center);

/** Bird orbit centers — fixed inland positions spread across the island so the
 *  flock circles over meadows, hills and the village, not open water. Matches
 *  ART.life.birds.craft exactly for proper alignment. */
const BIRD_CENTERS = ART.life.birds.craft.map((c) => ({ x: c.pos[0], z: c.pos[1] }));

/** Flock steering tuning — waypoints wander inside each gull's inland airspace;
 *  every bird chases its own waypoint and keeps clear of flockmates, so the
 *  group reads as one loose flock instead of five independent satellites. */
const FLOCK = {
  speedMin: 0.55,
  speedMax: 0.8,
  turnRate: 0.55, // max heading change rad/s — slow, heavy gull turns
  sepDist: 2.4, // personal-space radius between flockmates
  sepSteer: 0.5, // how hard separation bends the heading
  waypointDrift: 0.11, // waypoint wander frequency
};

/** Shared flock state — every gull publishes its position here so separation
 *  sees the whole flock (one tiny module array, no allocations per frame). */
const FLOCK_POS: THREE.Vector3[] = [];

function wrapAngle(a: number): number {
  return ((a + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
}

/** A single butterfly: figure-8 loop (Lissajous) + fast wing flutter. */
function Butterfly({ index }: { index: number }) {
  const cfg = ART.life.butterflies;
  const g = useRef<THREE.Group>(null);
  const lWing = useRef<THREE.Group>(null);
  const rWing = useRef<THREE.Group>(null);
  const center = MEADOW_CENTERS[index % MEADOW_CENTERS.length];
  const color = cfg.color[index % cfg.color.length];
  const phase = index * 2.2; // desync each butterfly

  useFrame(({ clock }) => {
    const t = clock.elapsedTime * cfg.speed + phase;
    if (g.current) {
      // Figure-8: x = sin(t), z = sin(t)cos(t) → a smooth lemniscate loop.
      const x = Math.sin(t) * cfg.loopA;
      const z = Math.sin(t) * Math.cos(t) * cfg.loopB * 2;
      g.current.position.set(center[0] + x, cfg.baseHeight + Math.sin(t * 2) * cfg.bob, center[1] + z);
      // Face travel direction (approx from the lemniscate tangent).
      g.current.rotation.y = Math.atan2(Math.cos(t), Math.cos(2 * t)) + Math.PI / 2;
    }
    // Wings lie flat and flap UP/down so they read from the angled top-down camera.
    const flap = Math.sin(clock.elapsedTime * cfg.wingSpeed + phase) * 0.7 + 0.2;
    if (lWing.current) lWing.current.rotation.z = flap;
    if (rWing.current) rWing.current.rotation.z = -flap;
  });

  return (
    <group ref={g}>
      {/* Each wing is a flat plane offset outward from a hinge at the body line. */}
      <group ref={lWing}>
        <mesh position={[-cfg.size * 0.6, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[cfg.size, cfg.size * 1.3]} />
          <meshStandardMaterial color={color} side={THREE.DoubleSide} roughness={0.5} transparent opacity={0.92} />
        </mesh>
      </group>
      <group ref={rWing}>
        <mesh position={[cfg.size * 0.6, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[cfg.size, cfg.size * 1.3]} />
          <meshStandardMaterial color={color} side={THREE.DoubleSide} roughness={0.5} transparent opacity={0.92} />
        </mesh>
      </group>
    </group>
  );
}

/** A single seagull in the flock. Movement is proper steering, not a rail:
 *  each gull chases a waypoint that wanders through its inland airspace,
 *  banks into every turn in proportion to the turn rate, keeps clear of its
 *  flockmates, and alternates bursts of slow wing-beats with long locked-wing
 *  glides (nose dipping slightly as it sinks). The model is a correctly
 *  proportioned low-poly gull — slim fuselage, distinct head with a two-tone
 *  beak, long TAPERED swept wings with dark tips, and a small fanned tail. */
function Bird({ index }: { index: number }) {
  const cfg = ART.life.birds;
  const c = cfg.craft[index % cfg.craft.length];
  const center = BIRD_CENTERS[index % cfg.craft.length];
  const g = useRef<THREE.Group>(null);
  const lWing = useRef<THREE.Group>(null);
  const rWing = useRef<THREE.Group>(null);

  // Per-gull flight state — lives across frames in a ref, seeded from the craft
  // anchor so birds start spread out instead of stacked on one point.
  const st = useRef({
    heading: index * 2.4,
    x: center.x + Math.cos(index * 2.4) * c.radius * 0.5,
    y: c.height + 0, // +0 widens the literal-union height to plain number
    z: center.z + Math.sin(index * 2.4) * c.radius * 0.5,
    vy: 0,
  });

  useFrame(({ clock }, delta) => {
    if (!g.current) return;
    const s = st.current;
    const t = clock.elapsedTime;
    const dt = Math.min(delta, 0.05); // keep steering stable through frame drops
    const ph = index * 2.1;

    // 1. The waypoint wanders through this gull's inland airspace — a smooth
    //    two-frequency Lissajous around the inland anchor, so paths never repeat.
    const amp = c.radius * 0.9;
    const wx = center.x + Math.cos(t * FLOCK.waypointDrift * c.speed * 10 + ph) * amp
      + Math.sin(t * 0.05 + ph * 2) * amp * 0.4;
    const wz = center.z + Math.sin(t * FLOCK.waypointDrift * c.speed * 13 + ph * 1.7) * amp * 0.9;
    let desired = Math.atan2(wx - s.x, wz - s.z); // heading: +Z nose convention

    // 2. Separation — bend away from any flockmate inside personal space.
    for (let i = 0; i < FLOCK_POS.length; i++) {
      if (i === index) continue;
      const o = FLOCK_POS[i];
      if (!o) continue;
      const dx = s.x - o.x, dz = s.z - o.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 1e-4 && d2 < FLOCK.sepDist * FLOCK.sepDist) {
        desired += wrapAngle(Math.atan2(dx, dz) - desired) * FLOCK.sepSteer * (1 - Math.sqrt(d2) / FLOCK.sepDist);
      }
    }

    // 3. Turn toward the desired heading at a limited rate — heavy, gull-like.
    const turn = wrapAngle(desired - s.heading);
    const maxTurn = FLOCK.turnRate * dt;
    const appliedTurn = THREE.MathUtils.clamp(turn, -maxTurn, maxTurn);
    s.heading = wrapAngle(s.heading + appliedTurn);

    // 4. Advance + publish position for the rest of the flock.
    const speed = FLOCK.speedMin + (FLOCK.speedMax - FLOCK.speedMin) * (0.5 + 0.5 * Math.sin(t * 0.13 + ph));
    s.x += Math.sin(s.heading) * speed * dt;
    s.z += Math.cos(s.heading) * speed * dt;
    // Altitude: ease toward the craft layer plus a slow thermal drift.
    const targetY = c.height + Math.sin(t * 0.3 + ph) * 1.4;
    const newY = s.y + (targetY - s.y) * Math.min(1, dt * 0.35);
    s.vy = (newY - s.y) / Math.max(dt, 1e-4);
    s.y = newY;
    if (!FLOCK_POS[index]) FLOCK_POS[index] = new THREE.Vector3();
    FLOCK_POS[index].set(s.x, s.y, s.z);

    // 5. Pose — yaw along the heading, bank proportional to the turn rate
    //    (straight glide = level, hard turn = pronounced lean, like a real gull),
    //    pitch following the climb/sink rate.
    g.current.position.set(s.x, s.y, s.z);
    g.current.rotation.y = s.heading;
    g.current.rotation.z = THREE.MathUtils.clamp(-appliedTurn / Math.max(maxTurn, 1e-4), -1, 1) * 0.45;
    g.current.rotation.x = THREE.MathUtils.clamp(-s.vy * 0.25, -0.22, 0.22);

    // 6. Flap–glide cycle: a short burst of lazy beats, then a long glide with
    //    the wings locked in a shallow dihedral V. Per-gull cycle length +
    //    phase so the flock never pumps in unison.
    const cyc = ((t + ph * 2.6) % cfg.glideCycle) / cfg.glideCycle;
    const beating = cyc < 0.3 ? 1 : 0;
    const beat = Math.sin(t * cfg.flap * Math.PI * 2 + ph);
    const glideHold = 0.16;
    const up = glideHold + Math.max(0, beat) * 0.5 * beating * (1 - cfg.glide);
    if (lWing.current) lWing.current.rotation.x = up;
    if (rWing.current) rWing.current.rotation.x = up;
  });

  // Wing planform — long, tapered and swept back, leading edge sweeping out
  // from the shoulder to a narrow dark tip (built flat in XY, then laid level).
  const leftWingGeo = useMemo(() => {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0.16);
    sh.lineTo(-0.85, 0.1);
    sh.lineTo(-1.55, -0.12);
    sh.lineTo(-1.42, -0.2);
    sh.lineTo(-0.55, -0.24);
    sh.lineTo(0, -0.18);
    sh.closePath();
    const geo = new THREE.ShapeGeometry(sh);
    geo.rotateX(-Math.PI / 2); // lie flat, hinge along the shoulder line
    return geo;
  }, []);
  const rightWingGeo = useMemo(() => {
    const geo = leftWingGeo.clone();
    geo.scale(-1, 1, 1);
    geo.computeVertexNormals();
    return geo;
  }, [leftWingGeo]);
  const tailGeo = useMemo(() => {
    const sh = new THREE.Shape();
    sh.moveTo(-0.16, 0);
    sh.lineTo(0.16, 0);
    sh.lineTo(0.1, -0.4);
    sh.lineTo(-0.1, -0.4);
    sh.closePath();
    const geo = new THREE.ShapeGeometry(sh);
    geo.rotateX(-Math.PI / 2);
    return geo;
  }, []);

  return (
    <group ref={g} scale={cfg.size}>
      {/* Fuselage — slim, slightly chesty, nose +Z. */}
      <mesh scale={[0.22, 0.22, 0.78]} castShadow>
        <sphereGeometry args={[0.5, 10, 8]} />
        <meshStandardMaterial color={cfg.body} roughness={0.6} flatShading />
      </mesh>
      {/* Distinct head, raised a touch like a gull in gliding flight. */}
      <mesh position={[0, 0.13, 0.46]} scale={0.24} castShadow>
        <sphereGeometry args={[0.5, 8, 6]} />
        <meshStandardMaterial color={cfg.body} roughness={0.6} flatShading />
      </mesh>
      {/* Two-tone beak — yellow with a darker tip so it reads at distance. */}
      <mesh position={[0, 0.1, 0.66]} rotation={[Math.PI / 2, 0, 0]}>
        <coneGeometry args={[0.05, 0.28, 5]} />
        <meshStandardMaterial color={cfg.beak} roughness={0.5} />
      </mesh>
      <mesh position={[0, 0.1, 0.8]}>
        <sphereGeometry args={[0.028, 5, 4]} />
        <meshStandardMaterial color="#c2452f" roughness={0.5} />
      </mesh>
      {/* Fanned tail at the back, canted slightly upward. */}
      <mesh geometry={tailGeo} position={[0, 0.04, -0.36]} rotation={[0.18, 0, 0]}>
        <meshStandardMaterial color={cfg.wing} side={THREE.DoubleSide} roughness={0.6} />
      </mesh>
      {/* Wings — hinged at the shoulders; rotation.x raises BOTH tips for the
       *  beat + the dihedral glide hold. Dark tips sit at the outer edge. */}
      <group ref={lWing} position={[-0.08, 0.09, 0.04]}>
        <mesh geometry={leftWingGeo}>
          <meshStandardMaterial color={cfg.wing} side={THREE.DoubleSide} roughness={0.6} />
        </mesh>
        <mesh position={[-1.34, 0, -0.14]} rotation={[-Math.PI / 2, 0, 0.5]}>
          <planeGeometry args={[0.5, 0.2]} />
          <meshStandardMaterial color={cfg.wingTip} side={THREE.DoubleSide} roughness={0.6} />
        </mesh>
      </group>
      <group ref={rWing} position={[0.08, 0.09, 0.04]}>
        <mesh geometry={rightWingGeo}>
          <meshStandardMaterial color={cfg.wing} side={THREE.DoubleSide} roughness={0.6} />
        </mesh>
        <mesh position={[1.34, 0, -0.14]} rotation={[-Math.PI / 2, 0, -0.5]}>
          <planeGeometry args={[0.5, 0.2]} />
          <meshStandardMaterial color={cfg.wingTip} side={THREE.DoubleSide} roughness={0.6} />
        </mesh>
      </group>
    </group>
  );
}

/** Soft expanding rings on the M4 pond basin — subtle, staggered, fading out. */
function PondRipples() {
  const cfg = ART.life.ripples;
  const pond = ART.zones.pondsides[0];
  const rings = useRef<THREE.Mesh[]>([]);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    rings.current.forEach((ring, i) => {
      if (!ring) return;
      // Each ring runs its own slow cycle, staggered so they never sync.
      const local = ((t + (i * cfg.period) / cfg.count) % cfg.period) / cfg.period; // 0..1
      const r = 0.3 + local * cfg.maxRadius;
      ring.scale.setScalar(r);
      const mat = ring.material as THREE.MeshBasicMaterial;
      mat.opacity = (1 - local) * 0.28; // fade as it expands
    });
  });
  if (!pond) return null;
  return (
    <group position={[pond.center[0], POND_WATER_Y + 0.02, pond.center[1]]}>
      {Array.from({ length: cfg.count }, (_, i) => (
        <mesh key={i} ref={(m) => { if (m) rings.current[i] = m; }} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.82, 1.0, 40]} />
          <meshBasicMaterial color={cfg.color} transparent opacity={0.2} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      ))}
    </group>
  );
}

export function AmbientLife() {
  const bf = ART.life.butterflies.count;
  const bd = ART.life.birds.count;
  return (
    <group>
      {Array.from({ length: bf }, (_, i) => <Butterfly key={`bf-${i}`} index={i} />)}
      {Array.from({ length: bd }, (_, i) => <Bird key={`bd-${i}`} index={i} />)}
      <PondRipples />
    </group>
  );
}
