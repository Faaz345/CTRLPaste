"use client";

import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { ART, terrainHeightAt } from "@/lib/world3d";

/**
 * A small cast of stylized villagers living calm idle lives on the island —
 * walking the paths, resting on a bench by the pond, hauling a crate, or
 * chatting by the stone arch. Cheap: a robed body + head + hair + two arms
 * (and two swinging feet for walkers). Nothing interactive — purely ambient
 * motion, terrain-projected so nobody sinks through the grass.
 */

const V = ART.villagers;

/** Polyline length + position/direction at arc-length s (for looping walkers). */
function routeState(route: [number, number][]) {
  const pts = route.map(([x, z]) => new THREE.Vector3(x, 0, z));
  let total = 0;
  const acc = [0];
  for (let i = 1; i < pts.length; i++) { total += pts[i].distanceTo(pts[i - 1]); acc.push(total); }
  return { pts, total, acc };
}

function pointAt(rs: ReturnType<typeof routeState>, s: number): { pos: THREE.Vector3; dir: number } {
  const { pts, total, acc } = rs;
  const ss = ((s % total) + total) % total;
  let i = 1;
  while (i < acc.length - 1 && acc[i] < ss) i++;
  const a = pts[i - 1], b = pts[i];
  const t = (ss - acc[i - 1]) / Math.max(1e-6, acc[i] - acc[i - 1]);
  const pos = a.clone().lerp(b, t);
  return { pos, dir: Math.atan2(b.x - a.x, b.z - a.z) };
}

type Activity = "walk" | "bench" | "carry" | "talk" | "farm" | "fish" | "mine" | "chop" | "craft" | "herd";

/** A single stylized villager with profession-based behaviors. `base` is the ground height it stands on. */
function Villager({ activity, pos, route, shirt, hair, phase, face, base, tool }: {
  activity: Activity; pos: [number, number]; route?: [number, number][]; shirt: number; hair: number; phase: number; face?: number; base: number; tool?: string;
}) {
  const g = useRef<THREE.Group>(null);
  const lArm = useRef<THREE.Group>(null);
  const rArm = useRef<THREE.Group>(null);
  const lFoot = useRef<THREE.Mesh>(null);
  const rFoot = useRef<THREE.Mesh>(null);
  const rs = useMemo(() => (route ? routeState(route) : null), [route]);
  const shirtColor = V.shirt[shirt % V.shirt.length];
  const hairColor = V.hair[hair % V.hair.length];
  const basePos = useMemo(() => {
    const [x, z] = pos;
    return new THREE.Vector3(x, base, z);
  }, [pos, base]);

  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    if (!g.current) return;

    if ((activity === "walk" || activity === "carry") && rs) {
      // Loop along the route; face travel direction.
      const sp = activity === "carry" ? V.speed * 0.6 : V.speed;
      const { pos: p, dir } = pointAt(rs, (t * sp + phase) % rs.total);
      g.current.position.set(p.x, terrainHeightAt(p.x, p.z) + V.bob * Math.sin(t * 8 + phase), p.z);
      g.current.rotation.y = dir;
      const swing = Math.sin(t * 8 + phase) * 0.5;
      if (lArm.current) lArm.current.rotation.x = swing;
      if (rArm.current) rArm.current.rotation.x = -swing;
      if (lFoot.current) lFoot.current.position.z = 0.06 + swing * 0.08;
      if (rFoot.current) rFoot.current.position.z = 0.06 - swing * 0.08;
    } else if (activity === "bench") {
      // Seated: torso tipped back a touch, gentle breathe.
      g.current.position.set(basePos.x, basePos.y - 0.18, basePos.z);
      g.current.rotation.y = face ?? 0;
      const br = Math.sin(t * 1.5 + phase) * 0.03;
      g.current.rotation.x = -0.08 + br;
    } else if (activity === "talk") {
      // Talking: alternate arm gestures + a slight bob.
      g.current.position.set(basePos.x, basePos.y + Math.sin(t * 2.2 + phase) * 0.02, basePos.z);
      g.current.rotation.y = face ?? 0;
      const gest = Math.sin(t * 3 + phase) * 0.4;
      if (lArm.current) lArm.current.rotation.x = -0.2 + gest;
      if (rArm.current) rArm.current.rotation.x = -0.2 - gest * 0.6;
    } else if (activity === "farm") {
      // Farming: hoeing motion - raising and striking tool + slight body bend
      g.current.position.set(basePos.x, basePos.y, basePos.z);
      g.current.rotation.y = face ?? 0;
      const hoeCycle = Math.sin(t * 1.8 + phase) * 0.5 + 0.5; // 0 to 1
      const bend = -0.15 * hoeCycle; // bend forward when striking
      g.current.rotation.x = bend;
      if (rArm.current) {
        rArm.current.rotation.x = -2.5 + hoeCycle * 2.8; // raise and strike
        rArm.current.rotation.z = 0.3;
      }
    } else if (activity === "fish") {
      // Fishing: standing still, holding rod, occasional gentle cast motion
      g.current.position.set(basePos.x, basePos.y, basePos.z);
      g.current.rotation.y = face ?? Math.PI * 0.5;
      const castCycle = Math.sin(t * 0.4 + phase) > 0.8 ? 1 : 0;
      const castMotion = Math.sin(t * 0.4 + phase) * 0.3;
      if (rArm.current) {
        rArm.current.rotation.x = -1.8 + castMotion; // holding rod forward
        rArm.current.rotation.z = -0.2;
      }
      if (lArm.current) {
        lArm.current.rotation.x = -0.5 + castMotion * 0.3;
      }
    } else if (activity === "mine") {
      // Mining: pickaxe swinging motion - overhead swing with body rotation
      g.current.position.set(basePos.x, basePos.y, basePos.z);
      g.current.rotation.y = (face ?? 0) + Math.sin(t * 1.2 + phase) * 0.1;
      const swingCycle = Math.sin(t * 1.5 + phase);
      if (rArm.current) {
        rArm.current.rotation.x = -2.8 + (swingCycle + 1) * 1.2; // overhead pickaxe swing
        rArm.current.rotation.z = -0.4;
      }
      if (lArm.current) {
        lArm.current.rotation.x = -0.3 - swingCycle * 0.2;
      }
    } else if (activity === "chop") {
      // Woodcutting: axe swinging motion - similar to mining but more forceful
      g.current.position.set(basePos.x, basePos.y, basePos.z);
      g.current.rotation.y = (face ?? 0) + Math.sin(t * 1.3 + phase) * 0.15;
      const chopCycle = Math.sin(t * 1.4 + phase);
      if (rArm.current) {
        rArm.current.rotation.x = -3.0 + (chopCycle + 1) * 1.3; // overhead axe swing
        rArm.current.rotation.z = -0.5;
      }
      if (lArm.current) {
        lArm.current.rotation.x = -0.4 - chopCycle * 0.25;
      }
    } else if (activity === "craft") {
      // Crafting: hammering motion - repetitive arm movement
      g.current.position.set(basePos.x, basePos.y, basePos.z);
      g.current.rotation.y = face ?? 0;
      const hammerCycle = Math.sin(t * 2.5 + phase);
      if (rArm.current) {
        rArm.current.rotation.x = -1.5 + (hammerCycle + 1) * 0.8; // hammering
        rArm.current.rotation.z = 0.2;
      }
      if (lArm.current) {
        lArm.current.rotation.x = -0.6;
      }
    } else if (activity === "herd") {
      // Herding: holding staff, looking around, slow walking pattern
      const walkCycle = Math.sin(t * 0.6 + phase);
      const walkRadius = 2.5;
      const px = basePos.x + Math.cos(walkCycle) * walkRadius;
      const pz = basePos.z + Math.sin(walkCycle * 0.7) * walkRadius;
      g.current.position.set(px, terrainHeightAt(px, pz) + V.bob * Math.sin(t * 4 + phase), pz);
      g.current.rotation.y = Math.atan2(Math.cos(walkCycle), Math.sin(walkCycle * 0.7)) + Math.PI / 2;
      if (rArm.current) rArm.current.rotation.x = -0.8; // holding staff
      if (lArm.current) lArm.current.rotation.x = -0.6;
    }
  });

  return (
    <group ref={g} position={basePos.toArray()} rotation={[0, face ?? 0, 0]}>
      {/* Robe/torso — a soft tapered cylinder in a shirt colour. */}
      <mesh position={[0, 0.27, 0]} castShadow>
        <cylinderGeometry args={[0.17, 0.24, 0.5, 10]} />
        <meshStandardMaterial color={shirtColor} roughness={0.85} />
      </mesh>
      {/* Head. */}
      <mesh position={[0, 0.62, 0]} castShadow>
        <sphereGeometry args={[0.15, 14, 12]} />
        <meshStandardMaterial color={V.skin} roughness={0.7} />
      </mesh>
      {/* Hair cap. */}
      <mesh position={[0, 0.66, -0.01]} scale={[1.04, 0.7, 1.04]} castShadow>
        <sphereGeometry args={[0.15, 12, 10]} />
        <meshStandardMaterial color={hairColor} roughness={0.9} />
      </mesh>
      {/* Arms — hinged at the shoulders. */}
      <group ref={lArm} position={[-0.2, 0.46, 0]}>
        <mesh position={[0, -0.16, 0]} castShadow>
          <capsuleGeometry args={[0.05, 0.24, 4, 6]} />
          <meshStandardMaterial color={shirtColor} roughness={0.85} />
        </mesh>
      </group>
      <group ref={rArm} position={[0.2, 0.46, 0]}>
        <mesh position={[0, -0.16, 0]} castShadow>
          <capsuleGeometry args={[0.05, 0.24, 4, 6]} />
          <meshStandardMaterial color={shirtColor} roughness={0.85} />
        </mesh>
      </group>
      {/* Feet — only really visible for walkers (swing). */}
      <mesh ref={lFoot} position={[-0.08, 0.04, 0.06]} castShadow>
        <boxGeometry args={[0.1, 0.07, 0.16]} />
        <meshStandardMaterial color={V.pants} roughness={0.9} />
      </mesh>
      <mesh ref={rFoot} position={[0.08, 0.04, 0.06]} castShadow>
        <boxGeometry args={[0.1, 0.07, 0.16]} />
        <meshStandardMaterial color={V.pants} roughness={0.9} />
      </mesh>
      {/* Crate carried in front (carry activity). */}
      {activity === "carry" && (
        <mesh position={[0, 0.34, 0.28]} castShadow>
          <boxGeometry args={[0.34, 0.26, 0.26]} />
          <meshStandardMaterial color={ART.paths.wood} roughness={0.9} flatShading />
        </mesh>
      )}
    </group>
  );
}

/** A wooden bench (seat + backrest + legs). */
function Bench({ pos }: { pos: [number, number] }) {
  const y = terrainHeightAt(pos[0], pos[1]);
  return (
    <group position={[pos[0], y, pos[1]]} rotation={[0, Math.PI * 0.3, 0]}>
      <mesh position={[0, 0.26, 0]} castShadow receiveShadow>
        <boxGeometry args={[1.1, 0.08, 0.34]} />
        <meshStandardMaterial color={ART.paths.wood} roughness={0.85} />
      </mesh>
      <mesh position={[-0.45, 0.13, 0]} castShadow>
        <boxGeometry args={[0.08, 0.26, 0.32]} />
        <meshStandardMaterial color={ART.paths.woodDark} roughness={0.9} />
      </mesh>
      <mesh position={[0.45, 0.13, 0]} castShadow>
        <boxGeometry args={[0.08, 0.26, 0.32]} />
        <meshStandardMaterial color={ART.paths.woodDark} roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.42, -0.14]} castShadow>
        <boxGeometry args={[1.1, 0.3, 0.06]} />
        <meshStandardMaterial color={ART.paths.wood} roughness={0.85} />
      </mesh>
    </group>
  );
}

export function Villagers() {
  return (
    <group>
      {V.list.map((v, i) => {
        const x = v.pos[0], z = v.pos[1];
        const y = terrainHeightAt(x, z);
        
        // Farming
        if (v.activity === "farm") {
          return <Villager key={i} activity="farm" pos={[x, z]} shirt={v.shirt} hair={i} phase={i * 1.7} face={Math.PI * 0.6} base={y} tool={v.tool} />;
        }
        // Fishing
        if (v.activity === "fish") {
          return <Villager key={i} activity="fish" pos={[x, z]} shirt={v.shirt} hair={i} phase={i * 2.1} face={Math.PI * 0.8} base={y} tool={v.tool} />;
        }
        // Mining
        if (v.activity === "mine") {
          return <Villager key={i} activity="mine" pos={[x, z]} shirt={v.shirt} hair={i} phase={i * 1.9} face={Math.PI * 0.4} base={y} tool={v.tool} />;
        }
        // Woodcutting
        if (v.activity === "chop") {
          return <Villager key={i} activity="chop" pos={[x, z]} shirt={v.shirt} hair={i} phase={i * 2.3} face={Math.PI * 0.5} base={y} tool={v.tool} />;
        }
        // Crafting
        if (v.activity === "craft") {
          return <Villager key={i} activity="craft" pos={[x, z]} shirt={v.shirt} hair={i} phase={i * 1.5} face={Math.PI * 0.3} base={y} tool={v.tool} />;
        }
        // Herding
        if (v.activity === "herd") {
          return <Villager key={i} activity="herd" pos={[x, z]} shirt={v.shirt} hair={i} phase={i * 1.8} face={Math.PI * 0.7} base={y} tool={v.tool} />;
        }
        // Bench
        if (v.activity === "bench") {
          return (
            <group key={i}>
              <Bench pos={[x, z]} />
              <Villager activity="bench" pos={[x, z]} shirt={v.shirt} hair={i} phase={i * 1.7} face={Math.PI * 0.3} base={y} />
            </group>
          );
        }
        // Walking
        if (v.activity === "walk" && v.route) {
          const route = v.route.map((p) => [p[0], p[1]] as [number, number]);
          return <Villager key={i} activity="walk" pos={[x, z]} route={route} shirt={v.shirt} hair={i} phase={i * 1.7} base={y} />;
        }
        // Talking
        if (v.activity === "talk") {
          return (
            <group key={i}>
              <Villager activity="talk" pos={[x, z]} shirt={v.shirt} hair={i} phase={0} face={Math.PI * 0.5} base={y} />
              <Villager activity="talk" pos={[x + 0.9, z + 0.1]} shirt={(v.shirt + 2) % V.shirt.length} hair={i + 1} phase={1.4} face={Math.PI * 1.5} base={terrainHeightAt(x + 0.9, z + 0.1)} />
            </group>
          );
        }
        // Carrying
        if (v.activity === "carry" && v.route) {
          const route = v.route.map((p) => [p[0], p[1]] as [number, number]);
          return <Villager key={i} activity="carry" pos={[x, z]} route={route} shirt={v.shirt} hair={i} phase={i * 1.7} base={y} />;
        }
        return null;
      })}
    </group>
  );
}
