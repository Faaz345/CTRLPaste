"use client";

import { useCallback, useEffect, useMemo, useRef, useState, Component, type ReactNode } from "react";
import dynamic from "next/dynamic";
import { motion } from "framer-motion";
import { Box, Hand, ImagePlus, LocateFixed, Moon, Sun } from "lucide-react";
import { HubBuilding } from "@/components/ctrlpaste/hub-building";
import { Bush, Cloud3D, Pond, Rock, Tree } from "@/components/ctrlpaste/world-decor";
import { WorldButton } from "@/components/ctrlpaste/world-button";
import type { Overlays3DProps } from "@/components/ctrlpaste/world3d/overlays-3d";
import {
  AMBIENT_CLOUDS,
  AMBIENT_PARTICLES,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  ZOOM_MAX,
  ZOOM_MIN,
  clampCamera,
  generateDecorations,
  screenToWorld,
  toneForId,
  zoomAt,
  type Camera,
  type ScreenPoint,
  type WorldPoint,
} from "@/lib/world";
import type { WorldHub } from "@/lib/world-presence";
import { cn } from "@/lib/utils";

const DECORATIONS = generateDecorations();

/** WebGL scene, loaded client-only (no SSR — WebGL never runs on the server). */
const WorldScene = dynamic(
  () => import("@/components/ctrlpaste/world3d/world-scene").then((m) => m.WorldScene),
  { ssr: false },
);

/** One-time capability probe: WebGL support (cached across the module). */
let webglSupported: boolean | null = null;
function detectWebgl(): boolean {
  if (webglSupported !== null) return webglSupported;
  try {
    const c = document.createElement("canvas");
    webglSupported = !!(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    webglSupported = false;
  }
  return webglSupported;
}

/** World tilt angle in 3D map mode — how far the ground plane rotates toward
 * the camera. Volumetric objects sit flat on the plane and rise in +Z; THIS
 * tilt is what reveals their walls, roofs, and depth (objects never counter-
 * rotate — that would billboard them). Single source of truth: also drives the
 * hub-label counter-tilt so text stays readable, and the ambient birds. */
const TILT_DEG = 58;

/** Ambient birds — only shown in 3D mode (they live in the sky, which only
 * exists when the world is tilted). Deterministic so they don't reshuffle. */
const AMBIENT_BIRDS = [
  { id: "b1", x: 700, y: 900, z: 300, scale: 1.0, duration: 34, delay: 0 },
  { id: "b2", x: 1650, y: 1300, z: 430, scale: 0.78, duration: 43, delay: 6 },
  { id: "b3", x: 2600, y: 800, z: 240, scale: 1.15, duration: 37, delay: 12 },
  { id: "b4", x: 2100, y: 2000, z: 520, scale: 0.68, duration: 47, delay: 3 },
  { id: "b5", x: 1200, y: 2300, z: 360, scale: 0.92, duration: 40, delay: 9 },
  { id: "b6", x: 3100, y: 1700, z: 300, scale: 0.85, duration: 45, delay: 15 },
];

/** Catches any WebGL/r3f render throw (e.g. lost GPU context) and swaps to the
 * CSS renderer instead of blanking the whole app. */
class WebglBoundary extends Component<{ onFail: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch() { this.props.onFail(); }
  render() { return this.state.failed ? null : this.props.children; }
}

export type OwnHub = { position: WorldPoint; creating: boolean; status: string; expiring?: boolean; avatar?: string; name?: string };

export function WorldCanvas({
  camera,
  onCameraChange,
  ownHub,
  peerHubs = [],
  onOpenRadialMenu,
  onHubClick,
  onOwnHubClick,
  onOwnHubMove,
  onDropFiles,
  extraChildren,
  overlays3d,
  webgl = false,
  className,
  viewportRef: externalViewportRef,
  tilt3d = false,
  centerSignal = 0,
  night = false,
}: {
  camera: Camera;
  onCameraChange: (camera: Camera) => void;
  ownHub: OwnHub | null;
  /** Real connected sessions' hubs, live from the websocket world roster. */
  peerHubs?: WorldHub[];
  /** Opens the radial menu. `screen` is canvas-relative (for world resolution); clientX/Y are window coords (for placement under the cursor). `world` is the resolved world point (tilt-correct). */
  onOpenRadialMenu: (payload: { screen: ScreenPoint; clientX: number; clientY: number; world: WorldPoint }) => void;
  onHubClick: (hubId: string) => void;
  onOwnHubClick: () => void;
  /** Called continuously while the user drags their own hub to a new spot. */
  onOwnHubMove?: (world: WorldPoint) => void;
  onDropFiles?: (files: File[]) => void;
  extraChildren?: React.ReactNode;
  /** Structured overlay data for the WebGL renderer (connections/transfers/ceremony/QR). */
  overlays3d?: Overlays3DProps;
  /** When true (and supported), render the WebGL diorama instead of the CSS world. */
  webgl?: boolean;
  className?: string;
  /** Optional: receives the viewport element so the parent can measure the true camera viewport (not the window). */
  viewportRef?: React.MutableRefObject<HTMLElement | null>;
  /** When true, tilt the world plane into a 3D map surface (perspective + parallax). */
  tilt3d?: boolean;
  /** Bumped by the parent to trigger a one-shot WebGL camera re-frame (Center / locate hub). */
  centerSignal?: number;
  /** Night mood for the 3D diorama (moonlight, warm windows, active lighthouse). */
  night?: boolean;
}) {
  const viewportRef = useRef<HTMLElement>(null);
  // Expose the viewport element to the parent so app-level camera moves
  // (fly-to-hub, button zoom) measure the REAL canvas, not window.inner*.
  useEffect(() => {
    if (externalViewportRef) externalViewportRef.current = viewportRef.current;
  });

  // Decide renderer once mounted: WebGL when requested AND the client supports it.
  const [useWebgl, setUseWebgl] = useState(false);
  const webglFailed = useRef(false);
  useEffect(() => {
    setUseWebgl(webgl && !webglFailed.current && detectWebgl());
  }, [webgl]);

  const [showCamGuide, setShowCamGuide] = useState(false);
  useEffect(() => {
    if (useWebgl) {
      try { if (!localStorage.getItem("ctrlpaste:cam-guide")) setShowCamGuide(true); } catch { /* storage unavailable */ }
    }
  }, [useWebgl]);
  const dismissCamGuide = useCallback(() => {
    setShowCamGuide(false);
    try { localStorage.setItem("ctrlpaste:cam-guide", "1"); } catch { /* storage unavailable */ }
  }, []);

  const [isDragOver3d, setIsDragOver3d] = useState(false);
  const [isPanning, setIsPanning] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragState = useRef<{ pointerId: number; pointerType: string; startX: number; startY: number; startCamera: Camera; moved: boolean } | null>(null);
  const hubDragState = useRef<{ pointerId: number; startX: number; startY: number; moved: boolean } | null>(null);
  const pinchState = useRef<{ pointers: Map<number, ScreenPoint>; startDistance: number; startCamera: Camera } | null>(null);

  const clampToViewport = useCallback(
    (next: Camera) => {
      const rect = viewportRef.current?.getBoundingClientRect();
      if (!rect) return next;
      return clampCamera(next, rect.width, rect.height);
    },
    [],
  );

  const getRelativePoint = useCallback((clientX: number, clientY: number): ScreenPoint => {
    const rect = viewportRef.current?.getBoundingClientRect();
    return { x: clientX - (rect?.left ?? 0), y: clientY - (rect?.top ?? 0) };
  }, []);

  // Resolve the world point under a pointer/context event. In flat (2D) mode this
  // is the affine inverse of the camera transform. In tilted (3D) mode the plane
  // is rotated in CSS 3D — but the browser already inverse-projects the full
  // transform chain, so nativeEvent.offset* on the world-plane div (ambient layers
  // are pointer-events:none, so empty ground targets the plane) is world space
  // directly. Verified: a click on a tilted 4000×3000 plane reports offset === the
  // true world coord. Falls back to the affine path if offset is unavailable.
  const worldFromEvent = useCallback(
    (event: { nativeEvent: MouseEvent | PointerEvent }, point: ScreenPoint): WorldPoint => {
      if (tilt3d) {
        const ne = event.nativeEvent;
        if (typeof ne.offsetX === "number" && typeof ne.offsetY === "number") {
          return { x: ne.offsetX, y: ne.offsetY };
        }
      }
      return screenToWorld(point, camera);
    },
    [camera, tilt3d],
  );

  const handlePointerDown = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      // Right mouse button is reserved for the radial menu (handled in onContextMenu);
      // never start a pan or hub-drag with it.
      if (event.button === 2) return;
      const target = event.target as HTMLElement;
      const point = getRelativePoint(event.clientX, event.clientY);
      // Grabbing your own hub starts a hub drag instead of a camera pan.
      if (onOwnHubMove && target.closest("[data-own-hub]")) {
        hubDragState.current = { pointerId: event.pointerId, startX: point.x, startY: point.y, moved: false };
        (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
        return;
      }
      if (target.closest("[data-world-interactive]")) return;
      dragState.current = { pointerId: event.pointerId, pointerType: event.pointerType, startX: point.x, startY: point.y, startCamera: camera, moved: false };
      (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
    },
    [camera, getRelativePoint, onOwnHubMove],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const hubDrag = hubDragState.current;
      if (hubDrag && hubDrag.pointerId === event.pointerId) {
        const point = getRelativePoint(event.clientX, event.clientY);
        if (!hubDrag.moved && Math.hypot(point.x - hubDrag.startX, point.y - hubDrag.startY) > 6) hubDrag.moved = true;
        if (hubDrag.moved && onOwnHubMove) {
          const world = screenToWorld(point, camera);
          onOwnHubMove({
            x: Math.min(WORLD_WIDTH - 120, Math.max(120, world.x)),
            y: Math.min(WORLD_HEIGHT - 120, Math.max(120, world.y)),
          });
        }
        return;
      }
      const drag = dragState.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const point = getRelativePoint(event.clientX, event.clientY);
      const dx = point.x - drag.startX;
      const dy = point.y - drag.startY;
      if (Math.hypot(dx, dy) > 4) {
        drag.moved = true;
        setIsPanning(true);
      }
      if (drag.moved) {
        onCameraChange(clampToViewport({ ...drag.startCamera, x: drag.startCamera.x + dx, y: drag.startCamera.y + dy }));
      }
    },
    [camera, clampToViewport, getRelativePoint, onCameraChange, onOwnHubMove],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const hubDrag = hubDragState.current;
      if (hubDrag && hubDrag.pointerId === event.pointerId) {
        // If the hub actually moved, swallow the click the browser fires next
        // so dropping the hub doesn't also open the hub panel.
        if (hubDrag.moved) suppressHubClick.current = true;
        hubDragState.current = null;
        return;
      }
      const drag = dragState.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const wasClick = !drag.moved;
      const pointerType = drag.pointerType;
      dragState.current = null;
      setIsPanning(false);
      // Mouse: left-click only pans — the radial menu is opened with right-click
      // (see onContextMenu). Touch/pen have no right-click, so a tap opens the menu.
      if (wasClick && pointerType !== "mouse") {
        const point = getRelativePoint(event.clientX, event.clientY);
        onOpenRadialMenu({ screen: point, clientX: event.clientX, clientY: event.clientY, world: worldFromEvent(event, point) });
      }
    },
    [getRelativePoint, onOpenRadialMenu, worldFromEvent],
  );
  const suppressHubClick = useRef(false);

  const handleWheel = useCallback(
    (event: React.WheelEvent<HTMLElement>) => {
      event.preventDefault();
      const point = getRelativePoint(event.clientX, event.clientY);
      const factor = Math.exp(-event.deltaY * 0.0012);
      onCameraChange(clampToViewport(zoomAt(camera, point, camera.zoom * factor)));
    },
    [camera, clampToViewport, getRelativePoint, onCameraChange],
  );

  // Basic pinch-to-zoom for touch devices.
  const activePointers = useRef<Map<number, ScreenPoint>>(new Map());
  const onTouchPointerDown = useCallback((event: React.PointerEvent<HTMLElement>) => {
    activePointers.current.set(event.pointerId, getRelativePoint(event.clientX, event.clientY));
    if (activePointers.current.size === 2) {
      const [a, b] = Array.from(activePointers.current.values());
      pinchState.current = { pointers: new Map(activePointers.current), startDistance: Math.hypot(a.x - b.x, a.y - b.y), startCamera: camera };
      dragState.current = null;
    }
  }, [camera, getRelativePoint]);
  const onTouchPointerMove = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      if (!activePointers.current.has(event.pointerId)) return;
      activePointers.current.set(event.pointerId, getRelativePoint(event.clientX, event.clientY));
      const pinch = pinchState.current;
      if (pinch && activePointers.current.size === 2) {
        const [a, b] = Array.from(activePointers.current.values());
        const distance = Math.hypot(a.x - b.x, a.y - b.y);
        const midpoint = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const scale = distance / Math.max(pinch.startDistance, 1);
        onCameraChange(clampToViewport(zoomAt(pinch.startCamera, midpoint, pinch.startCamera.zoom * scale)));
      }
    },
    [clampToViewport, getRelativePoint, onCameraChange],
  );
  const onTouchPointerUp = useCallback((event: React.PointerEvent<HTMLElement>) => {
    activePointers.current.delete(event.pointerId);
    if (activePointers.current.size < 2) pinchState.current = null;
  }, []);

  // Keep the camera cover-fitted to the ACTUAL canvas element on mount and on
  // every element resize (sidebar collapse, grid changes, window resize alike).
  // ResizeObserver measures the true viewport; window.resize alone misses
  // layout-driven size changes. Reads the latest camera via a ref so a resize
  // never restores a stale position.
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    // Reclamp ONLY on real size changes. ResizeObserver auto-fires once on
    // observe; acting on that initial fire races the app's initial centering
    // (cameraRef updates during render, so the callback would clobber the
    // freshly-centered camera with the stale identity camera). Mount-time
    // clamping is already handled by the out-of-bounds effect below, which
    // reads the current camera directly.
    let lastWidth = element.getBoundingClientRect().width;
    let lastHeight = element.getBoundingClientRect().height;
    const observer = new ResizeObserver(() => {
      const rect = element.getBoundingClientRect();
      if (Math.abs(rect.width - lastWidth) < 1 && Math.abs(rect.height - lastHeight) < 1) return;
      lastWidth = rect.width;
      lastHeight = rect.height;
      onCameraChange(clampCamera(cameraRef.current, rect.width, rect.height));
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [onCameraChange]);

  // Safety net: any camera that arrives out of bounds (button zoom, fly-to, etc.)
  // is snapped back inside the world so no source can reveal out-of-world space.
  useEffect(() => {
    const clamped = clampToViewport(camera);
    if (Math.abs(clamped.x - camera.x) > 0.5 || Math.abs(clamped.y - camera.y) > 0.5 || Math.abs(clamped.zoom - camera.zoom) > 0.001) {
      onCameraChange(clamped);
    }
  }, [camera, clampToViewport, onCameraChange]);

  const worldTransform = useMemo(
    // Plane stays a flat translate+scale so camera-centering math (which assumes a
    // flat plane) keeps working. The 3D tilt lives on a wrapper that pivots around
    // the VIEWPORT CENTER (see below), so "locate my hub" still frames content.
    // scale3d (not 2D scale) so that under preserve-3d the objects' Z depth scales
    // with zoom too — a 2D scale leaves Z unscaled and flattens the 3D houses.
    () => `translate3d(${camera.x}px, ${camera.y}px, 0) scale3d(${camera.zoom}, ${camera.zoom}, ${camera.zoom})`,
    [camera.x, camera.y, camera.zoom],
  );

  // WebGL diorama branch: the <section> still owns viewportRef + file drop so the
  // parent's measuring and drag-drop keep working; the scene renders inside it.
  if (useWebgl) {
    return (
      <section
        ref={viewportRef}
        role="application"
        aria-label="Interactive 3D transfer world. Drag to orbit, scroll to zoom, right-click empty ground for actions."
        className={cn("world-viewport relative min-h-[570px] overflow-hidden rounded-[28px] border border-white/75 shadow-[0_26px_65px_rgba(98,77,168,.16)] sm:min-h-[640px] lg:h-full lg:min-h-[480px]", className)}
        onDragOver={event => {
          if (!onDropFiles) return;
          event.preventDefault();
          setIsDragOver3d(true);
        }}
        onDragLeave={() => setIsDragOver3d(false)}
        onDrop={event => {
          if (!onDropFiles) return;
          event.preventDefault();
          setIsDragOver3d(false);
          const files = Array.from(event.dataTransfer.files ?? []);
          if (files.length) onDropFiles(files);
        }}
      >
        <WebglBoundary onFail={() => { webglFailed.current = true; setUseWebgl(false); }}>
          <WorldScene
            camera={camera}
            onCameraChange={onCameraChange}
            ownHub={ownHub}
            peerHubs={peerHubs}
            onOpenRadialMenu={onOpenRadialMenu}
            onHubClick={onHubClick}
            onOwnHubClick={onOwnHubClick}
            onOwnHubMove={onOwnHubMove}
            overlays={overlays3d}
            centerSignal={centerSignal}
            night={night}
            onContextLost={() => { webglFailed.current = true; setUseWebgl(false); }}
          />
        </WebglBoundary>
        {isDragOver3d && (
          <div className="pointer-events-none absolute inset-3 z-40 grid place-items-center rounded-[22px] border-2 border-dashed border-[#7C5CFF] dark:border-[#b9a5ff] bg-[#EDE9FF]/55 dark:bg-[#241f3a]/55">
            <div className="flex flex-col items-center gap-2 text-[#5B3DE0] dark:text-[#a794ff]">
              <ImagePlus className="size-8" />
              <p className="text-sm font-bold">Drop files to send</p>
            </div>
          </div>
        )}
        {!ownHub && (
          <div className="pointer-events-none absolute inset-x-0 top-6 z-30 flex justify-center px-4">
            <motion.div
              initial={{ opacity: 0, y: -10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: [0.22, 0.8, 0.2, 1] }}
              className="glass-panel mascot-trigger flex items-center gap-2.5 rounded-full px-4 py-2 text-center shadow-sm"
            >
              <motion.span animate={{ scale: [1, 1.2, 1] }} transition={{ duration: 1.6, repeat: Infinity }} className="mascot-react grid size-6 shrink-0 place-items-center rounded-full bg-[#EDE9FF] dark:bg-[#241f3a] text-[#5B3DE0] dark:text-[#a794ff]"><Hand className="size-3.5" /></motion.span>
              <p className="text-xs font-semibold text-[#30255D] dark:text-[#e8e3ff] sm:text-sm">Right-click the world (or tap) for hub actions.</p>
            </motion.div>
          </div>
        )}
        {showCamGuide && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, delay: 1.2, ease: [0.22, 0.8, 0.2, 1] }}
            className="pointer-events-auto absolute inset-x-0 bottom-6 z-30 flex justify-center px-4"
          >
            <div className="glass-panel flex items-center gap-3 rounded-full px-5 py-2.5 shadow-sm">
              <span className="text-xs font-semibold text-[#30255D] dark:text-[#e8e3ff]">
                <span className="mr-2">🖱️</span>Drag to orbit · Scroll to zoom · Right-click for actions
              </span>
              <button
                type="button"
                onClick={dismissCamGuide}
                className="focus-ring shrink-0 text-[10px] font-bold text-[#7C5CFF] dark:text-[#a794ff] hover:text-[#5B3DE0] dark:hover:text-[#c4b5ff]"
              >
                Got it
              </button>
            </div>
          </motion.div>
        )}
      </section>
    );
  }

  return (
    <section
      ref={viewportRef}
      role="application"
      aria-label="Interactive transfer world. Drag to pan, scroll to zoom, right-click empty ground for actions."
      className={cn("world-viewport relative min-h-[570px] overflow-hidden rounded-[28px] border border-white/75 shadow-[0_26px_65px_rgba(98,77,168,.16)] sm:min-h-[640px] lg:h-full lg:min-h-[480px]", isPanning && "is-panning", className)}
      style={tilt3d ? { perspective: "1200px", perspectiveOrigin: "50% 42%" } : undefined}
      onPointerDown={event => {
        handlePointerDown(event);
        onTouchPointerDown(event);
      }}
      onPointerMove={event => {
        handlePointerMove(event);
        onTouchPointerMove(event);
      }}
      onPointerUp={event => {
        handlePointerUp(event);
        onTouchPointerUp(event);
      }}
      onPointerCancel={event => {
        dragState.current = null;
        setIsPanning(false);
        onTouchPointerUp(event);
      }}
      onWheel={handleWheel}
      onContextMenu={event => {
        // Right-click anywhere on open ground opens the radial menu, centered on the cursor.
        // Suppress the default browser menu. Ignore right-clicks on interactive world items.
        event.preventDefault();
        const target = event.target as HTMLElement;
        if (target.closest("[data-world-interactive]")) return;
        const point = getRelativePoint(event.clientX, event.clientY);
        onOpenRadialMenu({ screen: point, clientX: event.clientX, clientY: event.clientY, world: worldFromEvent(event, point) });
      }}
      onDragOver={event => {
        if (!onDropFiles) return;
        event.preventDefault();
        setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={event => {
        if (!onDropFiles) return;
        event.preventDefault();
        setIsDragOver(false);
        const files = Array.from(event.dataTransfer.files ?? []);
        if (files.length) onDropFiles(files);
      }}
    >
      <div aria-hidden="true" className="ground-layer absolute inset-0" style={{ willChange: "transform" }} />
      {/* Tilt layer: pivots the whole world around the VIEWPORT CENTER so a
       * camera-centered hub stays framed (the flat plane below keeps the
       * centering math simple). Flat mode → no transform, no cost. */}
      <div
        className="absolute inset-0"
        style={{
          transform: tilt3d ? `rotateX(${TILT_DEG}deg)` : undefined,
          transformStyle: tilt3d ? "preserve-3d" : undefined,
          transformOrigin: "50% 50%",
        }}
      >
      <div
        className="absolute top-0 left-0"
        style={{ width: WORLD_WIDTH, height: WORLD_HEIGHT, transform: worldTransform, transformOrigin: "0 0", transformStyle: tilt3d ? "preserve-3d" : undefined, willChange: "transform" }}
      >
        {/* Full-world hit surface. Empty-ground clicks target THIS (decorative
         * layers below are pointer-events:none), so in tilted 3D mode the browser
         * inverse-projects the click and nativeEvent.offset* === world coords.
         * Verified live before build. Harmless in flat mode (worldFromEvent still
         * uses the affine screenToWorld path there). */}
        <div aria-hidden="true" className="absolute inset-0" style={{ width: WORLD_WIDTH, height: WORLD_HEIGHT }} />
        <div aria-hidden="true" className="canvas-grid pointer-events-none absolute inset-0 opacity-80" style={{ width: WORLD_WIDTH, height: WORLD_HEIGHT }} />
        <div aria-hidden="true" className="world-aurora pointer-events-none absolute inset-0" style={{ width: WORLD_WIDTH, height: WORLD_HEIGHT, transform: tilt3d ? "translateZ(-60px)" : undefined }} />
        {AMBIENT_CLOUDS.map(cloud => (
          <div
            key={cloud.id}
            aria-hidden="true"
            className="world-cloud absolute"
            style={{
              left: cloud.x,
              top: cloud.y,
              transformStyle: tilt3d ? "preserve-3d" : undefined,
              // 3D: a real layered cloud volume lifted into the sky (translateZ),
              // NOT a billboarded sprite. Flat mode: the old CSS puff sprite.
              transform: tilt3d ? `translateZ(260px)` : undefined,
              animationDuration: `${cloud.duration}s`,
            }}
          >
            {tilt3d ? (
              <Cloud3D scale={cloud.scale} />
            ) : (
              <span className="cloud" style={{ transform: `scale(${cloud.scale})` }} />
            )}
          </div>
        ))}
        {AMBIENT_PARTICLES.map(particle => (
          <span
            key={particle.id}
            aria-hidden="true"
            className="particle pointer-events-none"
            style={{ left: particle.x, top: particle.y, "--particle-color": particle.color, "--particle-duration": `${particle.duration}s` } as React.CSSProperties}
          />
        ))}
        {DECORATIONS.map(deco => {
          // Flat (2D) mode keeps the lightweight CSS sprites. In 3D mode every
          // decoration is a real +Z volume that the world tilt reveals — no
          // billboarding, no counter-rotation. Ponds stay flat in both modes.
          if (!tilt3d) {
            return (
              <span
                key={deco.id}
                aria-hidden="true"
                className={`decoration-${deco.kind} pointer-events-none`}
                style={{ left: deco.x, top: deco.y, transformOrigin: "50% 100%", transform: `translate(-50%, -100%) scale(${deco.scale})` }}
              />
            );
          }
          return (
            <div
              key={deco.id}
              aria-hidden="true"
              className="pointer-events-none absolute"
              style={{ left: deco.x, top: deco.y, transformStyle: "preserve-3d" }}
            >
              {deco.kind === "tree" && <Tree id={deco.id} scale={deco.scale} />}
              {deco.kind === "bush" && <Bush id={deco.id} scale={deco.scale} />}
              {deco.kind === "stone" && <Rock id={deco.id} scale={deco.scale} />}
              {deco.kind === "pond" && <Pond scale={deco.scale} />}
            </div>
          );
        })}
        {/* Birds only exist in 3D mode — they fly in the sky above the tilted
         * ground. translateZ lifts them; the counter-tilt turns them to face the
         * camera; a slow left/right glide (bird-fly) makes them cross the world. */}
        {tilt3d && AMBIENT_BIRDS.map(bird => (
          <span
            key={bird.id}
            aria-hidden="true"
            className="world-bird pointer-events-none"
            style={{
              left: bird.x,
              top: bird.y,
              transform: `translateZ(${bird.z}px) rotateX(${-TILT_DEG}deg) scale(${bird.scale})`,
              animationDuration: `${bird.duration}s`,
              animationDelay: `${bird.delay}s`,
            }}
          />
        ))}
        {peerHubs.map(hub => (
          <motion.div
            key={hub.id}
            className="absolute z-10"
            initial={false}
            animate={{ left: hub.x, top: hub.y }}
            transition={{ type: "spring", stiffness: 120, damping: 20 }}
            style={{ left: hub.x, top: hub.y }}
          >
            <HubBuilding
              tone={toneForId(hub.name)}
              name={hub.name}
              avatar={hub.avatar}
              status="Online"
              tiltDeg={tilt3d ? TILT_DEG : 0}
              onClick={() => onHubClick(hub.id)}
            />
          </motion.div>
        ))}
        {ownHub && (
          <HubBuilding
            own
            creating={ownHub.creating}
            expiring={ownHub.expiring}
            avatar={ownHub.avatar}
            tone={toneForId(ownHub.name ?? "")}
            status={ownHub.status}
            tiltDeg={tilt3d ? TILT_DEG : 0}
            className="z-30 cursor-grab active:cursor-grabbing"
            style={{ left: ownHub.position.x, top: ownHub.position.y }}
            onClick={() => {
              if (suppressHubClick.current) {
                suppressHubClick.current = false;
                return;
              }
              onOwnHubClick();
            }}
          />
        )}
        {extraChildren}
      </div>
      </div>
      {isDragOver && (
        <div className="pointer-events-none absolute inset-3 z-40 grid place-items-center rounded-[22px] border-2 border-dashed border-[#7C5CFF] dark:border-[#b9a5ff] bg-[#EDE9FF]/55 dark:bg-[#241f3a]/55">
          <div className="flex flex-col items-center gap-2 text-[#5B3DE0] dark:text-[#a794ff]">
            <ImagePlus className="size-8" />
            <p className="text-sm font-bold">Drop files to send</p>
          </div>
        </div>
      )}
      {!ownHub && !isDragOver && (
        <div className="pointer-events-none absolute inset-x-0 top-6 z-30 flex justify-center px-4">
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: [0.22, 0.8, 0.2, 1] }}
            className="glass-panel mascot-trigger flex items-center gap-2.5 rounded-full px-4 py-2 text-center shadow-sm"
          >
            <motion.span animate={{ scale: [1, 1.2, 1] }} transition={{ duration: 1.6, repeat: Infinity }} className="mascot-react grid size-6 shrink-0 place-items-center rounded-full bg-[#EDE9FF] dark:bg-[#241f3a] text-[#5B3DE0] dark:text-[#a794ff]"><Hand className="size-3.5" /></motion.span>
            <p className="text-xs font-semibold text-[#30255D] dark:text-[#e8e3ff] sm:text-sm">Right-click the world (or tap) for hub actions.</p>
          </motion.div>
        </div>
      )}
    </section>
  );
}

export function ZoomCompass({ camera, onZoom, onHome, is3d, on3dToggle, night, onNightToggle }: { camera: Camera; onZoom: (factor: number) => void; onHome: () => void; is3d?: boolean; on3dToggle?: () => void; night?: boolean; onNightToggle?: () => void }) {
  return (
    <div className="glass-panel flex flex-col items-center gap-1.5 rounded-[20px] p-1.5" role="group" aria-label="Zoom controls">
      <WorldButton variant="soft" className="size-11 !min-h-0 !px-0" onClick={() => onZoom(1.2)} ariaLabel="Zoom in">
        +
      </WorldButton>
      <span className="text-[10px] font-semibold text-[#514779] dark:text-[#a49dc4]">{Math.round(camera.zoom * 100)}%</span>
      <WorldButton variant="soft" className="size-11 !min-h-0 !px-0" onClick={() => onZoom(1 / 1.2)} ariaLabel="Zoom out">
        −
      </WorldButton>
      <WorldButton variant="soft" className="size-11 !min-h-0 !px-0" onClick={onHome} ariaLabel={is3d ? "Center camera" : "Locate my hub"} title={is3d ? "Center camera" : "Locate my hub"}>
        <LocateFixed className="size-4" />
      </WorldButton>
      {on3dToggle && (
        <WorldButton
          variant="soft"
          className={cn("size-11 !min-h-0 !px-0", is3d && "!bg-[#5B3DE0] !text-white ring-2 ring-[#5B3DE0]/40")}
          onClick={on3dToggle}
          ariaLabel={is3d ? "Switch to flat 2D world" : "Switch to 3D world map"}
          title={is3d ? "3D world: on" : "3D world map (may lag on low-end devices)"}
        >
          <Box className="size-4" />
        </WorldButton>
      )}
      {onNightToggle && (
        <WorldButton
          variant="soft"
          className={cn("size-11 !min-h-0 !px-0", night && "!bg-[#2a2350] !text-white ring-2 ring-[#5B3DE0]/40")}
          onClick={onNightToggle}
          ariaLabel={night ? "Switch to day" : "Switch to night"}
          title={night ? "Night mode: on" : "Night mode"}
        >
          {night ? <Sun className="size-4" /> : <Moon className="size-4" />}
        </WorldButton>
      )}
    </div>
  );
}

export { ZOOM_MIN, ZOOM_MAX };
