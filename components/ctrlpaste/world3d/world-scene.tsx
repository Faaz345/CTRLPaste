"use client";

import { Component, useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { Canvas, useThree, useFrame, type ThreeEvent } from "@react-three/fiber";
import { OrbitControls, ContactShadows, Environment, Lightformer, Stars } from "@react-three/drei";
import { EffectComposer, Bloom, Vignette, HueSaturation, BrightnessContrast } from "@react-three/postprocessing";
import * as THREE from "three";
import {
  ART,
  PLATFORM_W,
  PLATFORM_D,
  CAMERA_MIN_DISTANCE,
  CAMERA_MAX_DISTANCE,
  cameraToTarget,
  zoomToDistance,
  targetToSceneVec,
  orbitToCamera,
  sceneToWorld,
  terrainHeightAt,
  FOG_NEAR,
  FOG_FAR,
} from "@/lib/world3d";
import { NightContext } from "@/components/ctrlpaste/world3d/night-context";
import { WORLD_WIDTH, WORLD_HEIGHT, ZOOM_MIN, ZOOM_MAX, type Camera, type WorldPoint, type ScreenPoint } from "@/lib/world";
import { toneForId } from "@/lib/world";
import { buildScatter } from "@/lib/world3d-scatter";
import type { WorldHub } from "@/lib/world-presence";
import type { OwnHub } from "@/components/ctrlpaste/world-canvas";
import { Platform, FLOATING_ISLANDS } from "@/components/ctrlpaste/world3d/platform";
import { Terrain } from "@/components/ctrlpaste/world3d/terrain";
import { Landmarks } from "@/components/ctrlpaste/world3d/landmarks";
import { Paths } from "@/components/ctrlpaste/world3d/paths";
import { Villagers } from "@/components/ctrlpaste/world3d/villagers";
import { AmbientLife } from "@/components/ctrlpaste/world3d/ambient-life";
import { ArtLayer } from "@/components/ctrlpaste/world3d/art-layer";
import { Hub3DHouse } from "@/components/ctrlpaste/world3d/hub-house";
import { Decor } from "@/components/ctrlpaste/world3d/decor";
import { Overlays3D, type Overlays3DProps } from "@/components/ctrlpaste/world3d/overlays-3d";

/** Isolates the post-processing composer: if Bloom fails to init (lost/exhausted
 *  GL context in constrained previews), drop bloom only — keep the 3D scene. */
class PostFxBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? null : this.props.children; }
}

/** Camera-tilt: the orbit sits steeper for a miniature-tabletop read. Elevation
 *  ratio of the polar angle. FOV stays 45° (narrowing would flatten perspective). */
const POLAR = Math.PI * 0.26; // ~47° from vertical → ~43° above horizon look-down

type SceneProps = {
  camera: Camera;
  onCameraChange: (camera: Camera) => void;
  ownHub: OwnHub | null;
  peerHubs: WorldHub[];
  onOpenRadialMenu: (payload: { screen: ScreenPoint; clientX: number; clientY: number; world: WorldPoint }) => void;
  onHubClick: (hubId: string) => void;
  onOwnHubClick: () => void;
  onOwnHubMove?: (world: WorldPoint) => void;
  overlays?: Overlays3DProps;
  onContextLost?: () => void;
  /** Bumped by the parent to trigger a one-shot re-frame (Center Camera / locate hub). */
  centerSignal?: number;
  /** Night mood: cool moonlight, warm windows, active lighthouse beam. */
  night?: boolean;
};

/** Shared ref to expose OrbitControls instance for house dragging lock. */
const globalControlsRef = { current: null as any };

/**
 * Bridges the parent's Camera {x,y,zoom} to OrbitControls. Blender/Sketchfab feel:
 * OrbitControls OWNS the view angle at all times (left=orbit, middle=pan, wheel=zoom,
 * damped). We only push the parent framing into the controls ONCE on mount (entering
 * 3D) and when `centerSignal` changes (explicit "Center Camera" / locate-hub) — never
 * on every camera tick, so the view never snaps back while the user is interacting.
 * We still emit the orbit target + zoom back so the parent stays roughly in sync
 * (that echo can't cause a reset, because apply is no longer tied to camera changes).
 */
function CameraBridge({ camera, onCameraChange, centerSignal = 0, hubs, controlsRef }: { camera: Camera; onCameraChange: (c: Camera) => void; centerSignal?: number; hubs: WorldPoint[]; controlsRef?: { current: any } }) {
  const controls = useRef<any>(null);
  const { size } = useThree();
  const applying = useRef(false); // guard against onChange feedback while we set
  const emitRef = useRef(onCameraChange);
  emitRef.current = onCameraChange;
  const cameraRef = useRef(camera); // read latest without subscribing
  cameraRef.current = camera;
  const lastEmittedZoom = useRef(camera.zoom);

  // Apply the parent framing (target + default angle + distance) to the controls.
  const applyFraming = useCallback(() => {
    const c = controls.current;
    if (!c) return;
    // Store reference for external access (house dragging)
    if (controlsRef) controlsRef.current = c;
    const cam = cameraRef.current;
    const target = cameraToTarget(cam, size.width, size.height);
    const targetVec = targetToSceneVec(target);
    const dist = zoomToDistance(cam.zoom);
    applying.current = true;
    c.target.copy(targetVec);
    const azimuth = Math.PI * 0.25;
    const offset = new THREE.Vector3(
      Math.sin(POLAR) * Math.sin(azimuth),
      Math.cos(POLAR),
      Math.sin(POLAR) * Math.cos(azimuth),
    ).multiplyScalar(dist);
    c.object.position.copy(targetVec.clone().add(offset));
    c.update();
    lastEmittedZoom.current = cam.zoom;
    applying.current = false;
  }, [size.width, size.height]);

  // Auto-frame ONCE on mount (entering 3D mode).
  useEffect(() => { applyFraming(); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  // Re-frame ONLY when the user explicitly asks (Center Camera / locate hub).
  const firstCenter = useRef(true);
  useEffect(() => {
    if (firstCenter.current) { firstCenter.current = false; return; } // skip initial
    applyFraming();
  }, [centerSignal, applyFraming]);

  // Zoom compass +/- buttons change camera.zoom externally: dolly to match while
  // PRESERVING the current orbit angle + target. Skip our own emitted echoes.
  useEffect(() => {
    if (Math.abs(camera.zoom - lastEmittedZoom.current) < 1e-3) return; // our echo
    const c = controls.current;
    if (!c) return;
    applying.current = true;
    const dir = c.object.position.clone().sub(c.target).normalize();
    c.object.position.copy(c.target.clone().add(dir.multiplyScalar(zoomToDistance(camera.zoom))));
    c.update();
    lastEmittedZoom.current = camera.zoom;
    applying.current = false;
  }, [camera.zoom]);

  // Controls → parent: emit throttled on user orbit/dolly/pan (angle preserved here).
  const raf = useRef(0);
  const handleChange = () => {
    if (applying.current) return;
    const c = controls.current;
    if (!c) return;
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      const t = c.target;
      const world = sceneToWorld(t.x, t.z);
      const dist = c.object.position.distanceTo(t);
      const next = orbitToCamera(world, dist, size.width, size.height);
      // The orbit may dolly past the parent's zoom band (wider scene limits);
      // echo the CLAMPED value so parent state stays consistent and the
      // zoom-sync effect never snaps the camera back to the narrower range.
      next.zoom = THREE.MathUtils.clamp(next.zoom, ZOOM_MIN, ZOOM_MAX);
      lastEmittedZoom.current = next.zoom;
      emitRef.current(next);
    });
  };

  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current); }, []);

  return (
    <>
      <OrbitControls
        ref={controls}
        makeDefault
        enablePan
        enableDamping
        dampingFactor={0.08}
        minDistance={CAMERA_MIN_DISTANCE}
        maxDistance={CAMERA_MAX_DISTANCE}
        // Wide polar range — near top-down detail views to near-horizon sweeps.
        // The low angle is safe because CameraGuard floors the camera above the
        // terrain every frame (soft-limit collision, Blender-style).
        minPolarAngle={Math.PI * 0.05}
        maxPolarAngle={Math.PI * 0.48}
        // Blender/Sketchfab: left=orbit, middle=pan, wheel=zoom. Right stays free for
        // the radial context menu (no right-drag pan).
        mouseButtons={{ LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: undefined as unknown as THREE.MOUSE }}
        onChange={handleChange}
      />
      {/* Collision-aware soft limits — runs after the controls' own update. */}
      <CameraGuard controls={controls} hubs={hubs} />
    </>
  );
}

type Obstacle = { x: number; y: number; z: number; r: number };

/** Collision-aware orbit guard — the "professional editor" soft limits. Runs
 *  AFTER OrbitControls' own per-frame update, so the controls re-derive their
 *  spherical state from the corrected position on the next frame — that's what
 *  makes the push-out feel damped instead of fighting the user's input.
 *  Guarantees, every single frame:
 *  - the orbit target stays on the island and above its surface,
 *  - the camera never drops below the terrain (so it can never go
 *    underneath the island),
 *  - the camera never enters a tree, landmark or hub house (analytic bounding
 *    spheres — exact and near-free, no raycasts).
 *  Terrain clearance samples terrainHeightAt, the SAME single source of truth
 *  every object stands on, so the camera can never clip the rendered surface.
 *  The extra pad covers the Breath group bobbing ±0.15 beneath the camera. */
const CAM_PAD = 0.2;
function CameraGuard({ controls, hubs }: { controls: { current: any }; hubs: WorldPoint[] }) {
  const halfW = (PLATFORM_W * ART.island.overhang) / 2;
  const halfH = (PLATFORM_D * ART.island.overhang) / 2;

  // Static obstacles built ONCE: scattered trees + the hand-placed landmarks.
  const obstacles = useMemo<Obstacle[]>(() => {
    const out: Obstacle[] = [];
    buildScatter().trees.forEach((t) => {
      out.push({ x: t.x, y: terrainHeightAt(t.x, t.z) + 1.25 * t.scale, z: t.z, r: 1.15 * t.scale + CAM_PAD });
    });
    const bounds: Record<string, { r: number; cy: number }> = {
      crystalSpire: { r: 1.7, cy: 2.6 },
      windmill: { r: 2.7, cy: 2.8 },
      lighthouse: { r: 1.9, cy: 3.4 },
      stoneArch: { r: 2.9, cy: 1.7 },
      standingStones: { r: 2.2, cy: 1.3 },
    };
    for (const [name, lm] of Object.entries(ART.landmarks)) {
      const b = bounds[name];
      if (!b) continue;
      out.push({ x: lm.pos[0], y: terrainHeightAt(lm.pos[0], lm.pos[1]) + b.cy, z: lm.pos[1], r: b.r + CAM_PAD });
    }
    return out;
  }, []);

  useFrame(() => {
    const c = controls.current;
    if (!c) return;
    const p = (c.object as THREE.Camera).position;
    const t = c.target as THREE.Vector3;

    // 1. Orbit target: keep it on the island and just above its surface so the
    //    pivot never dives underground or drifts off the platform edge.
    const rv = Math.hypot(t.x / halfW, t.z / halfH);
    if (rv > 1.35) { const k = 1.35 / rv; t.x *= k; t.z *= k; }
    const tFloor = terrainHeightAt(t.x, t.z) + 0.25;
    if (t.y < tFloor) t.y = tFloor;

    // 2. Hard floor: the camera never sinks below the terrain surface.
    const floorAt = (x: number, z: number) => terrainHeightAt(x, z) + 0.5;
    if (p.y < floorAt(p.x, p.z)) p.y = floorAt(p.x, p.z);

    // 3. Obstacle avoidance: push the camera out of any bounding sphere along
    //    the sphere normal — a gentle radial nudge that reads as a soft hit.
    for (let i = 0; i < obstacles.length; i++) {
      const o = obstacles[i];
      const dx = p.x - o.x, dy = p.y - o.y, dz = p.z - o.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < o.r * o.r) {
        const d = Math.sqrt(d2) || 1e-4;
        p.set(o.x + (dx / d) * o.r, o.y + (dy / d) * o.r, o.z + (dz / d) * o.r);
      }
    }
    // Hub houses move with presence, so their spheres resolve per frame.
    for (const h of hubs) {
      const s = targetToSceneVec(h);
      const gy = terrainHeightAt(s.x, s.z);
      const dx = p.x - s.x, dy = p.y - (gy + 1.5), dz = p.z - s.z;
      const r = 2.7;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 < r * r) {
        const d = Math.sqrt(d2) || 1e-4;
        p.set(s.x + (dx / d) * r, gy + 1.5 + (dy / d) * r, s.z + (dz / d) * r);
      }
    }

    // 4. Re-apply the floor — an obstacle push-out could have dipped us low.
    if (p.y < floorAt(p.x, p.z)) p.y = floorAt(p.x, p.z);
  });

  return null;
}

/** Gentle idle camera breath — a tiny bob applied to the whole scene group. */
function Breath({ children }: { children: React.ReactNode }) {
  const g = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (g.current) g.current.position.y = Math.sin(clock.elapsedTime * 0.5) * 0.15;
  });
  return <group ref={g}>{children}</group>;
}

/** Raycast the platform top for empty-ground right-click / own-hub drag. */
function useGroundPoint() {
  const plane = useMemo(() => new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), []);
  return (e: ThreeEvent<PointerEvent | MouseEvent>): WorldPoint | null => {
    const hit = new THREE.Vector3();
    if (!e.ray.intersectPlane(plane, hit)) return null;
    return sceneToWorld(hit.x, hit.z);
  };
}

/** Camera-following gradient sky dome — the horizon band is pinned to the scene
 *  fog colour so the land melts into the sky seamlessly (no hard horizon line
 *  from drei's <Sky>). Replaces the atmospheric-scattering Sky with a cheap
 *  shader hemisphere whose palette lerps with the cinematic day/night ease.
 *  Radius must exceed the camera far plane so it never clips. */
function SkyDome({ night }: { night: boolean }) {
  const mesh = useRef<THREE.Mesh>(null);
  const mat = useRef<THREE.ShaderMaterial>(null);
  const { camera } = useThree();
  const dTop = useMemo(() => new THREE.Color(ART.light.day.bg), []);
  const dHz = useMemo(() => new THREE.Color(ART.light.day.fog), []);
  const nTop = useMemo(() => new THREE.Color(ART.light.night.bg), []);
  const nHz = useMemo(() => new THREE.Color(ART.light.night.fog), []);
  const dSunDir = useMemo(() => new THREE.Vector3(...ART.light.day.sunPosition).normalize(), []);
  const nSunDir = useMemo(() => new THREE.Vector3(...ART.light.night.sunPosition).normalize(), []);
  const moodK = useRef(night ? 1 : 0);
  useFrame((_, delta) => {
    if (mesh.current) mesh.current.position.copy(camera.position);
    if (!mat.current) return;
    const u = mat.current.uniforms;
    const tgt = night ? 1 : 0;
    moodK.current = THREE.MathUtils.clamp(
      moodK.current + Math.sign(tgt - moodK.current) * Math.min(Math.abs(tgt - moodK.current), delta / 3.0),
      0, 1,
    );
    const m = moodK.current * moodK.current * (3 - 2 * moodK.current);
    u.uTop.value.lerpColors(dTop, nTop, m);
    u.uHorizon.value.lerpColors(dHz, nHz, m);
    u.uSunDir.value.lerpVectors(dSunDir, nSunDir, m).normalize();
    u.uSunStr.value = THREE.MathUtils.lerp(0.18, 0.04, m);
  });
  return (
    <mesh ref={mesh} renderOrder={-1000}>
      {/* Radius 400 > camera far 360 — no clipping, no far-plane z-fight. */}
      <sphereGeometry args={[400, 32, 16]} />
      <shaderMaterial
        ref={mat}
        side={THREE.BackSide}
        depthWrite={false}
        depthTest={false}
        fog={false}
        uniforms={{
          uTop: { value: dTop.clone() },
          uHorizon: { value: dHz.clone() },
          uSunDir: { value: dSunDir.clone() },
          uSunStr: { value: 0.18 },
        }}
        vertexShader={`
          varying vec3 vDir;
          void main(){
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_Position.z = gl_Position.w; // push to far plane
          }
        `}
        fragmentShader={`
          varying vec3 vDir;
          uniform vec3 uTop; uniform vec3 uHorizon; uniform vec3 uSunDir; uniform float uSunStr;
          void main(){
            float h = vDir.y;
            float t = pow(max(h, 0.0), 0.42);
            vec3 col = mix(uHorizon, uTop, t);
            float sunDot = max(dot(normalize(vDir), uSunDir), 0.0);
            col += vec3(1.0, 0.92, 0.72) * pow(sunDot, 24.0) * uSunStr;
            col = mix(col, uHorizon, smoothstep(0.04, -0.12, h));
            gl_FragColor = vec4(col, 1.0);
          }
        `}
      />
    </mesh>
  );
}


function SceneContents({
  camera, onCameraChange, ownHub, peerHubs, onOpenRadialMenu, onHubClick, onOwnHubClick, onOwnHubMove, overlays, onContextLost, centerSignal, night = false,
}: SceneProps) {
  const groundPoint = useGroundPoint();
  const dragging = useRef(false);
  const controlsRef = useRef<any>(null); // reference to OrbitControls for enabling/disabling
  const gl = useThree((s) => s.gl);
  const L = night ? ART.light.night : ART.light.day;

  // Cinematic mood driver — lerps fog, background, and every scene light over
  // ~3s with the same smoothstep curve as the water shader in Platform, so the
  // whole scene transitions as one cinematic beat (no snap on day/night toggle).
  const fogRef = useRef<THREE.Fog>(null);
  const bgRef = useRef<THREE.Color>(null);
  const hemiRef = useRef<THREE.HemisphereLight>(null);
  const hemiGndTmp = useMemo(() => new THREE.Color(), []);
  const ambRef = useRef<THREE.AmbientLight>(null);
  const sunRef = useRef<THREE.DirectionalLight>(null);
  const sunColRef = useRef<THREE.Color>(null);
  const mp = useMemo(() => ({
    dFog: new THREE.Color(ART.light.day.fog), nFog: new THREE.Color(ART.light.night.fog),
    dBg: new THREE.Color(ART.light.day.bg), nBg: new THREE.Color(ART.light.night.bg),
    dSky: new THREE.Color(ART.light.day.skyColor), nSky: new THREE.Color(ART.light.night.skyColor),
    dGnd: new THREE.Color(ART.light.day.groundColor), nGnd: new THREE.Color(ART.light.night.groundColor),
    dSun: new THREE.Color(ART.light.day.sunColor), nSun: new THREE.Color(ART.light.night.sunColor),
    dSunPos: new THREE.Vector3(...ART.light.day.sunPosition), nSunPos: new THREE.Vector3(...ART.light.night.sunPosition),
    dHemi: ART.light.day.hemiIntensity, nHemi: ART.light.night.hemiIntensity,
    dAmb: ART.light.day.ambientIntensity, nAmb: ART.light.night.ambientIntensity,
    dSunI: ART.light.day.sunIntensity, nSunI: ART.light.night.sunIntensity,
  }), []);
  const moodK = useRef(night ? 1 : 0);
  useFrame((_, delta) => {
    const tgt = night ? 1 : 0;
    moodK.current = THREE.MathUtils.clamp(
      moodK.current + Math.sign(tgt - moodK.current) * Math.min(Math.abs(tgt - moodK.current), delta / 3.0),
      0, 1,
    );
    const m = moodK.current * moodK.current * (3 - 2 * moodK.current);
    if (fogRef.current) fogRef.current.color.lerpColors(mp.dFog, mp.nFog, m);
    if (bgRef.current) bgRef.current.lerpColors(mp.dBg, mp.nBg, m);
    if (hemiRef.current) {
      hemiRef.current.color.lerpColors(mp.dSky, mp.nSky, m);
      hemiGndTmp.lerpColors(mp.dGnd, mp.nGnd, m);
      hemiRef.current.groundColor.copy(hemiGndTmp);
      hemiRef.current.intensity = THREE.MathUtils.lerp(mp.dHemi, mp.nHemi, m);
    }
    if (ambRef.current) ambRef.current.intensity = THREE.MathUtils.lerp(mp.dAmb, mp.nAmb, m);
    if (sunRef.current) {
      sunRef.current.intensity = THREE.MathUtils.lerp(mp.dSunI, mp.nSunI, m);
      sunRef.current.position.lerpVectors(mp.dSunPos, mp.nSunPos, m);
    }
    if (sunColRef.current) sunColRef.current.lerpColors(mp.dSun, mp.nSun, m);
  });

  // Hub house world positions for the camera obstacle guard — houses move with
  // presence, so the list rebuilds on presence changes (never per frame).
  const hubPoints = useMemo(() => {
    const pts: WorldPoint[] = peerHubs.map((h) => ({ x: h.x, y: h.y }));
    if (ownHub) pts.push({ x: ownHub.position.x, y: ownHub.position.y });
    return pts;
  }, [peerHubs, ownHub]);

  // Lock camera orbit while dragging the own hub house — prevents the whole
  // scene from rotating when the user is trying to reposition their house.
  const handleOwnHubPointerDown = useCallback(() => {
    dragging.current = true;
    if (controlsRef.current) {
      controlsRef.current.enabled = false;
    }
  }, []);

  const handleOwnHubPointerUp = useCallback(() => {
    dragging.current = false;
    if (controlsRef.current) {
      controlsRef.current.enabled = true;
    }
  }, []);

  // Global pointerup listener ensures controls are re-enabled even if pointer
  // leaves the house mesh before releasing (safety net).
  useEffect(() => {
    const handleGlobalPointerUp = () => {
      if (dragging.current) {
        dragging.current = false;
        if (controlsRef.current) {
          controlsRef.current.enabled = true;
        }
      }
    };
    window.addEventListener('pointerup', handleGlobalPointerUp);
    return () => window.removeEventListener('pointerup', handleGlobalPointerUp);
  }, []);

  // A lost GL context (constrained/headless previews, driver resets) leaves a
  // blank canvas — tell the parent so it can drop to the CSS renderer.
  useEffect(() => {
    if (!onContextLost) return;
    const el = gl.domElement;
    const onLost = () => onContextLost();
    if (gl.getContext().isContextLost()) onContextLost();
    el.addEventListener("webglcontextlost", onLost);
    return () => el.removeEventListener("webglcontextlost", onLost);
  }, [gl, onContextLost]);

  // Skip the post-processing composer on software renderers (headless previews),
  // where the extra render targets can exhaust and lose the GL context.
  const postfx = useMemo(() => {
    try {
      const ctx = gl.getContext();
      if (ctx.isContextLost()) return false;
      const dbg = ctx.getExtension("WEBGL_debug_renderer_info");
      const r = dbg ? String(ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : "";
      return !/swiftshader|llvmpipe|software|basic render/i.test(r);
    } catch { return false; }
  }, [gl]);

  const handleContext = (e: ThreeEvent<MouseEvent>) => {
    e.nativeEvent.preventDefault();
    const world = groundPoint(e);
    if (!world) return;
    onOpenRadialMenu({
      screen: { x: e.nativeEvent.offsetX, y: e.nativeEvent.offsetY },
      clientX: e.nativeEvent.clientX,
      clientY: e.nativeEvent.clientY,
      world,
    });
  };

  return (
    <NightContext.Provider value={night}>
      <color ref={bgRef} attach="background" args={[L.bg]} />
      <fog ref={fogRef} attach="fog" args={[L.fog, FOG_NEAR, FOG_FAR]} />
      {/* Camera-centered gradient sky dome — horizon colour = fog colour so the
       *  land melts into the sky seamlessly. Replaces drei <Sky> whose fixed
       *  atmospheric horizon never matched the custom fog band. */}
      <SkyDome night={night} />
      {night && (
        <>
          <Stars radius={120} depth={40} count={1400} factor={3} saturation={0} fade speed={0.4} />
          {/* Soft moon disc up where the cool key comes from, with a hazy additive
           *  halo so the night feels calm and moonlit rather than just dark. Both
           *  bypass fog so the moon stays crisp at distance. */}
          <mesh position={[-30, 46, -22]}>
            <sphereGeometry args={[6.5, 24, 24]} />
            <meshBasicMaterial color="#a9b6e6" transparent opacity={0.06} blending={THREE.AdditiveBlending} depthWrite={false} fog={false} />
          </mesh>
          <mesh position={[-30, 46, -22]}>
            <sphereGeometry args={[3.2, 24, 24]} />
            <meshBasicMaterial color="#eef2ff" fog={false} />
          </mesh>
        </>
      )}

      {/* Lighting rig — warm key + cool fill, tuned for a Pixar/Nintendo
       * miniature read. Day/night moods share the same directions (coherent
       * shadows); only colour/intensity swap. All values in ART.light. */}
      <hemisphereLight ref={hemiRef} color={L.skyColor} groundColor={L.groundColor} intensity={L.hemiIntensity} />

      <ambientLight ref={ambRef} intensity={L.ambientIntensity} />
      {/* Shadow frustum widened for the enlarged island so
       *  terrain features and landmarks still cast — stylized soft shadows
       *  tolerate the slightly coarser texel density at 2048. */}
      <directionalLight
        ref={sunRef}
        color={L.sunColor}
        position={L.sunPosition}
        intensity={L.sunIntensity}
        castShadow
        shadow-mapSize={[ART.light.shadowMapSize, ART.light.shadowMapSize]}
        shadow-camera-left={-50}
        shadow-camera-right={50}
        shadow-camera-top={50}
        shadow-camera-bottom={-50}
        shadow-radius={ART.light.shadowRadius}
        shadow-bias={-0.0004}
        shadow-normalBias={0.03}
      >
        <color ref={sunColRef} attach="color" args={[L.sunColor]} />
      </directionalLight>
      {/* Image-based fill from a LOCAL, procedurally-built cubemap (no CDN). The
       * Lightformers echo the M2 rig direction: a big warm key panel where the sun
       * is, a cool sky dome, and a soft ground bounce. Wrapped in ArtLayer so any
       * init failure degrades to "no IBL" without ever tripping WebglBoundary. */}
      {postfx && (
        <ArtLayer>
          <Environment resolution={128} environmentIntensity={L.envIntensity}>
            {/* Cool sky fill — large panel overhead. */}
            <Lightformer form="rect" intensity={1.2} color={L.skyColor} scale={[20, 20, 1]} position={[0, 12, 0]} rotation={[Math.PI / 2, 0, 0]} />
            {/* Warm key — panel on the sun side (matches directionalLight azimuth). */}
            <Lightformer form="rect" intensity={2.5} color={L.sunColor} scale={[12, 12, 1]} position={[10, 9, 8]} rotation={[-Math.PI / 4, Math.PI / 5, 0]} />
            {/* Warm ground bounce — low, soft. */}
            <Lightformer form="rect" intensity={0.6} color={L.groundColor} scale={[24, 24, 1]} position={[0, -6, 0]} rotation={[-Math.PI / 2, 0, 0]} />
            {/* Two rim accents for gentle edge separation. */}
            <Lightformer form="circle" intensity={0.9} color="#ffffff" scale={4} position={[-10, 6, -6]} />
            <Lightformer form="circle" intensity={0.7} color={L.skyColor} scale={3} position={[6, 5, -10]} />
          </Environment>
        </ArtLayer>
      )}

      <Breath>
        {/* Invisible ground catcher for right-click on empty platform. */}
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0.01, 0]}
          onContextMenu={handleContext}
          onPointerMove={(e) => {
            if (!dragging.current || !onOwnHubMove) return;
            const world = groundPoint(e);
            if (!world) return;
            onOwnHubMove({
              x: Math.min(WORLD_WIDTH - 120, Math.max(120, world.x)),
              y: Math.min(WORLD_HEIGHT - 120, Math.max(120, world.y)),
            });
          }}
        >
          <planeGeometry args={[PLATFORM_W, PLATFORM_D]} />
          <meshBasicMaterial visible={false} />
        </mesh>

        {/* Floating islands with their terrain — single expanded main island only */}
        {FLOATING_ISLANDS.map((island) => (
          <Platform
            key={`platform-${island.id}`}
            variant={island.variant}
            position={island.pos}
            scale={island.scale}
          />
        ))}
        <Terrain />
        <Paths />
        <Landmarks />
        <Decor />
        <Villagers />
        <AmbientLife />

        {peerHubs.map((hub) => (
          <Hub3DHouse
            key={hub.id}
            worldX={hub.x}
            worldY={hub.y}
            tone={toneForId(hub.name)}
            name={hub.name}
            avatar={hub.avatar}
            status="Online"
            onClick={() => onHubClick(hub.id)}
          />
        ))}

        {ownHub && (
          <Hub3DHouse
            worldX={ownHub.position.x}
            worldY={ownHub.position.y}
            tone={toneForId(ownHub.name ?? "")}
            name={ownHub.name ?? "Your hub"}
            avatar={ownHub.avatar}
            status={ownHub.status}
            own
            creating={ownHub.creating}
            expiring={ownHub.expiring}
            onClick={onOwnHubClick}
            onPointerDownHub={onOwnHubMove ? handleOwnHubPointerDown : undefined}
            onPointerUpHub={onOwnHubMove ? handleOwnHubPointerUp : undefined}
          />
        )}

        {overlays && <Overlays3D {...overlays} />}
      </Breath>

      {/* Soft grounded contact shadow across the whole platform. Values in ART. */}
      <ContactShadows position={[0, 0.02, 0]} scale={PLATFORM_W * ART.island.overhang} resolution={1024} blur={ART.contactShadow.blur} opacity={ART.contactShadow.opacity} far={12} color="#4a3a6e" />

      {postfx && (
        <PostFxBoundary>
          <EffectComposer>
            {/* Subtle: only true highlights bloom, so it reads as sheen not haze. */}
            <Bloom intensity={ART.bloom.intensity} luminanceThreshold={ART.bloom.threshold} luminanceSmoothing={ART.bloom.smoothing} mipmapBlur />
            {/* Colour grade — a touch of saturation + contrast for a polished,
             *  handcrafted feel (kept small so it never looks filtered). */}
            <HueSaturation saturation={ART.grade.saturation - 1} />
            <BrightnessContrast brightness={ART.grade.brightness - 1} contrast={ART.grade.contrast - 1} />
            {/* Vignette — gentle edge falloff to focus the eye on the island. */}
            <Vignette offset={ART.vignette.offset} darkness={ART.vignette.darkness} />
          </EffectComposer>
        </PostFxBoundary>
      )}

      <CameraBridge 
        camera={camera} 
        onCameraChange={onCameraChange} 
        centerSignal={centerSignal} 
        hubs={hubPoints}
        controlsRef={controlsRef}
      />
    </NightContext.Provider>
  );
}

export function WorldScene(props: SceneProps) {
  return (
    <Canvas
      shadows="percentage"
      dpr={[1, 1.5]}
      gl={{ antialias: true, powerPreference: "high-performance" }}
      camera={{ fov: 45, near: 0.1, far: 360, position: [0, 40, 40] }}
      style={{ position: "absolute", inset: 0, touchAction: "none" }}
    >
      <SceneContents {...props} />
    </Canvas>
  );
}

