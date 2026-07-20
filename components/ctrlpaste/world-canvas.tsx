"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Hand, ImagePlus, Sparkles } from "lucide-react";
import { HubBuilding } from "@/components/ctrlpaste/hub-building";
import { WorldButton } from "@/components/ctrlpaste/world-button";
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
  className,
  viewportRef: externalViewportRef,
}: {
  camera: Camera;
  onCameraChange: (camera: Camera) => void;
  ownHub: OwnHub | null;
  /** Real connected sessions' hubs, live from the websocket world roster. */
  peerHubs?: WorldHub[];
  /** Opens the radial menu. `screen` is canvas-relative (for world resolution); clientX/Y are window coords (for placement under the cursor). */
  onOpenRadialMenu: (payload: { screen: ScreenPoint; clientX: number; clientY: number }) => void;
  onHubClick: (hubId: string) => void;
  onOwnHubClick: () => void;
  /** Called continuously while the user drags their own hub to a new spot. */
  onOwnHubMove?: (world: WorldPoint) => void;
  onDropFiles?: (files: File[]) => void;
  extraChildren?: React.ReactNode;
  className?: string;
  /** Optional: receives the viewport element so the parent can measure the true camera viewport (not the window). */
  viewportRef?: React.MutableRefObject<HTMLElement | null>;
}) {
  const viewportRef = useRef<HTMLElement>(null);
  // Expose the viewport element to the parent so app-level camera moves
  // (fly-to-hub, button zoom) measure the REAL canvas, not window.inner*.
  useEffect(() => {
    if (externalViewportRef) externalViewportRef.current = viewportRef.current;
  });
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
        onOpenRadialMenu({ screen: point, clientX: event.clientX, clientY: event.clientY });
      }
    },
    [getRelativePoint, onOpenRadialMenu],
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
    () => `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.zoom})`,
    [camera.x, camera.y, camera.zoom],
  );

  return (
    <section
      ref={viewportRef}
      role="application"
      aria-label="Interactive transfer world. Drag to pan, scroll to zoom, right-click empty ground for actions."
      className={cn("world-viewport relative min-h-[570px] overflow-hidden rounded-[28px] border border-white/75 shadow-[0_26px_65px_rgba(98,77,168,.16)] sm:min-h-[640px] lg:h-full lg:min-h-[480px]", isPanning && "is-panning", className)}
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
        onOpenRadialMenu({ screen: point, clientX: event.clientX, clientY: event.clientY });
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
      <div
        className="absolute top-0 left-0"
        style={{ width: WORLD_WIDTH, height: WORLD_HEIGHT, transform: worldTransform, transformOrigin: "0 0", willChange: "transform" }}
      >
        <div aria-hidden="true" className="canvas-grid absolute inset-0 opacity-80" style={{ width: WORLD_WIDTH, height: WORLD_HEIGHT }} />
        <div aria-hidden="true" className="world-aurora absolute inset-0" style={{ width: WORLD_WIDTH, height: WORLD_HEIGHT }} />
        {AMBIENT_CLOUDS.map(cloud => (
          <span
            key={cloud.id}
            aria-hidden="true"
            className="cloud world-cloud"
            style={{ left: cloud.x, top: cloud.y, transform: `scale(${cloud.scale})`, animationDuration: `${cloud.duration}s` }}
          />
        ))}
        {AMBIENT_PARTICLES.map(particle => (
          <span
            key={particle.id}
            aria-hidden="true"
            className="particle"
            style={{ left: particle.x, top: particle.y, "--particle-color": particle.color, "--particle-duration": `${particle.duration}s` } as React.CSSProperties}
          />
        ))}
        {DECORATIONS.map(deco => (
          <span
            key={deco.id}
            aria-hidden="true"
            className={`decoration-${deco.kind}`}
            style={{ left: deco.x, top: deco.y, transform: `translate(-50%, -100%) scale(${deco.scale})` }}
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
      {isDragOver && (
        <div className="pointer-events-none absolute inset-3 z-40 grid place-items-center rounded-[22px] border-2 border-dashed border-[#7C5CFF] bg-[#EDE9FF]/55">
          <div className="flex flex-col items-center gap-2 text-[#5B3DE0]">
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
            <motion.span animate={{ scale: [1, 1.2, 1] }} transition={{ duration: 1.6, repeat: Infinity }} className="mascot-react grid size-6 shrink-0 place-items-center rounded-full bg-[#EDE9FF] text-[#5B3DE0]"><Hand className="size-3.5" /></motion.span>
            <p className="text-xs font-semibold text-[#30255D] sm:text-sm">Right-click the world (or tap) for hub actions.</p>
          </motion.div>
        </div>
      )}
    </section>
  );
}

export function ZoomCompass({ camera, onZoom, onHome }: { camera: Camera; onZoom: (factor: number) => void; onHome: () => void }) {
  return (
    <div className="glass-panel flex flex-col items-center gap-1.5 rounded-[20px] p-1.5" role="group" aria-label="Zoom controls">
      <WorldButton variant="soft" className="size-11 !min-h-0 !px-0" onClick={() => onZoom(1.2)} ariaLabel="Zoom in">
        +
      </WorldButton>
      <span className="text-[10px] font-semibold text-[#514779]">{Math.round(camera.zoom * 100)}%</span>
      <WorldButton variant="soft" className="size-11 !min-h-0 !px-0" onClick={() => onZoom(1 / 1.2)} ariaLabel="Zoom out">
        −
      </WorldButton>
      <WorldButton variant="soft" className="size-11 !min-h-0 !px-0" onClick={onHome} ariaLabel="Center on my hub" title="Locate my hub">
        <Sparkles className="size-4" />
      </WorldButton>
    </div>
  );
}

export { ZOOM_MIN, ZOOM_MAX };
