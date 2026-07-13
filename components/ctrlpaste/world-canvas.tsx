"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Clipboard, FolderUp, Image as ImageIcon, ImagePlus, Sparkles } from "lucide-react";
import { HubBuilding } from "@/components/ctrlpaste/hub-building";
import { WorldButton } from "@/components/ctrlpaste/world-button";
import {
  ANONYMOUS_HUBS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  ZOOM_MAX,
  ZOOM_MIN,
  clampCamera,
  generateDecorations,
  zoomAt,
  type Camera,
  type ScreenPoint,
  type WorldPoint,
} from "@/lib/world";
import { cn } from "@/lib/utils";

const DECORATIONS = generateDecorations();

const AMBIENT_ROUTES: { id: string; from: WorldPoint; to: WorldPoint; icon: typeof ImageIcon; color: string; delay: number }[] = [
  { id: "r1", from: { x: 900, y: 620 }, to: { x: 2050, y: 480 }, icon: ImageIcon, color: "#7C5CFF", delay: 0.4 },
  { id: "r2", from: { x: 2050, y: 480 }, to: { x: 3120, y: 940 }, icon: Clipboard, color: "#FF61D6", delay: 1.6 },
  { id: "r3", from: { x: 1120, y: 1620 }, to: { x: 1780, y: 2260 }, icon: FolderUp, color: "#35E0FF", delay: 2.4 },
  { id: "r4", from: { x: 2860, y: 1980 }, to: { x: 2380, y: 1420 }, icon: ImageIcon, color: "#FFD166", delay: 3.1 },
];

function TransferToken({ from, to, delay, color, icon: Icon }: { from: WorldPoint; to: WorldPoint; delay: number; color: string; icon: typeof ImageIcon }) {
  return (
    <motion.div
      aria-hidden="true"
      initial={{ opacity: 0, x: from.x, y: from.y, scale: 0.75 }}
      animate={{ opacity: [0, 1, 1, 0], x: [from.x, (from.x + to.x) / 2, to.x], y: [from.y, (from.y + to.y) / 2, to.y], scale: [0.75, 1, 0.9] }}
      transition={{ duration: 3.8, delay, repeat: Infinity, repeatDelay: 2.2, ease: "easeInOut" }}
      className="absolute z-20 grid size-8 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-xl border border-white/80 bg-white/82 shadow-sm backdrop-blur"
      style={{ color }}
    >
      <Icon className="size-4" />
    </motion.div>
  );
}

export type OwnHub = { position: WorldPoint; creating: boolean; status: string; expiring?: boolean };

export function WorldCanvas({
  camera,
  onCameraChange,
  ownHub,
  onEmptyGroundInteract,
  onHubClick,
  onOwnHubClick,
  onDropFiles,
  extraChildren,
  className,
}: {
  camera: Camera;
  onCameraChange: (camera: Camera) => void;
  ownHub: OwnHub | null;
  onEmptyGroundInteract: (screenPoint: ScreenPoint) => void;
  onHubClick: (hubId: string) => void;
  onOwnHubClick: () => void;
  onDropFiles?: (files: File[]) => void;
  extraChildren?: React.ReactNode;
  className?: string;
}) {
  const viewportRef = useRef<HTMLElement>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const dragState = useRef<{ pointerId: number; startX: number; startY: number; startCamera: Camera; moved: boolean } | null>(null);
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
      const target = event.target as HTMLElement;
      const point = getRelativePoint(event.clientX, event.clientY);
      if (target.closest("[data-world-interactive]")) return;
      dragState.current = { pointerId: event.pointerId, startX: point.x, startY: point.y, startCamera: camera, moved: false };
      (event.target as HTMLElement).setPointerCapture?.(event.pointerId);
    },
    [camera, getRelativePoint],
  );

  const handlePointerMove = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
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
    [clampToViewport, getRelativePoint, onCameraChange],
  );

  const handlePointerUp = useCallback(
    (event: React.PointerEvent<HTMLElement>) => {
      const drag = dragState.current;
      if (!drag || drag.pointerId !== event.pointerId) return;
      const wasClick = !drag.moved;
      dragState.current = null;
      setIsPanning(false);
      if (wasClick) {
        const point = getRelativePoint(event.clientX, event.clientY);
        onEmptyGroundInteract(point);
      }
    },
    [getRelativePoint, onEmptyGroundInteract],
  );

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

  useEffect(() => {
    const handleResize = () => onCameraChange(clampToViewport(camera));
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const worldTransform = useMemo(
    () => `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.zoom})`,
    [camera.x, camera.y, camera.zoom],
  );

  return (
    <section
      ref={viewportRef}
      role="application"
      aria-label="Interactive transfer world. Drag to pan, scroll to zoom, click empty ground for actions."
      className={cn("world-viewport relative min-h-[570px] overflow-hidden rounded-[28px] border border-white/75 shadow-[0_26px_65px_rgba(98,77,168,.16)] sm:min-h-[640px] lg:min-h-0", isPanning && "is-panning", className)}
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
        {DECORATIONS.map(deco => (
          <span
            key={deco.id}
            aria-hidden="true"
            className={`decoration-${deco.kind}`}
            style={{ left: deco.x, top: deco.y, transform: `translate(-50%, -100%) scale(${deco.scale})` }}
          />
        ))}
        <svg aria-hidden="true" width={WORLD_WIDTH} height={WORLD_HEIGHT} className="absolute inset-0">
          {AMBIENT_ROUTES.map(route => (
            <path
              key={route.id}
              d={`M${route.from.x} ${route.from.y} Q ${(route.from.x + route.to.x) / 2} ${(route.from.y + route.to.y) / 2 - 60} ${route.to.x} ${route.to.y}`}
              fill="none"
              className="transfer-path"
              strokeWidth={3}
              style={{ "--path-color": route.color } as React.CSSProperties}
            />
          ))}
        </svg>
        {AMBIENT_ROUTES.map(route => (
          <TransferToken key={route.id} from={route.from} to={route.to} delay={route.delay} color={route.color} icon={route.icon} />
        ))}
        {ANONYMOUS_HUBS.map(hub => (
          <HubBuilding
            key={hub.id}
            tone={hub.tone}
            name={hub.name}
            status={hub.status}
            desaturated
            className="z-10"
            style={{ left: hub.x, top: hub.y }}
            onClick={() => onHubClick(hub.id)}
          />
        ))}
        {ownHub && (
          <HubBuilding
            own
            creating={ownHub.creating}
            expiring={ownHub.expiring}
            tone="purple"
            status={ownHub.status}
            className="z-30"
            style={{ left: ownHub.position.x, top: ownHub.position.y }}
            onClick={onOwnHubClick}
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
