"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import QRCode from "qrcode";
import { Clipboard, FolderUp, Grid3X3, HeartHandshake, House, Keyboard, MoreHorizontal, QrCode, Send, Sparkles, Volume2, VolumeX } from "lucide-react";
import { CtrlPasteLogo, CtrlPasteMark } from "@/components/ctrlpaste/logo";
import { WorldButton } from "@/components/ctrlpaste/world-button";
import { WorldCanvas, ZoomCompass, type OwnHub } from "@/components/ctrlpaste/world-canvas";
import { RadialMenu, resolveRadialContext, type RadialAction } from "@/components/ctrlpaste/radial-menu";
import { HubPanel } from "@/components/ctrlpaste/hub-panel";
import { ANONYMOUS_HUBS, HUB_PROXIMITY_RADIUS, WORLD_HEIGHT, WORLD_WIDTH, cameraCenteredOn, distance, screenToWorld, zoomAt, type Camera, type WorldPoint } from "@/lib/world";
import { cn } from "@/lib/utils";
import { createHubRequest, fetchHubRequest } from "@/lib/hub-client";
import { normalizeHubCode } from "@/lib/codes";
import { useHubConnection } from "@/lib/use-hub-connection";

type Drawer = "qr" | "code" | null;

/** Ceremony stages: 0 idle · 1 ripple · 2 scaffold · 3 rise · 4 flag/windows · 5 complete. */
const CEREMONY_TIMINGS = [150, 500, 900, 1150, 1400];
const HOME_POINT: WorldPoint = { x: WORLD_WIDTH / 2 - 100, y: WORLD_HEIGHT / 2 };

function playChord(frequencies: number[]) {
  if (typeof window === "undefined") return;
  const AudioContextConstructor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextConstructor) return;
  const audio = new AudioContextConstructor();
  frequencies.forEach((frequency, index) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    oscillator.frequency.value = frequency;
    oscillator.type = "sine";
    gain.gain.setValueAtTime(0.0001, audio.currentTime + index * 0.08);
    gain.gain.exponentialRampToValueAtTime(0.07, audio.currentTime + index * 0.08 + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + index * 0.08 + 0.17);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(audio.currentTime + index * 0.08);
    oscillator.stop(audio.currentTime + index * 0.08 + 0.2);
  });
}

/** Renders a real scannable QR code for a hub join URL. Falls back to a soft placeholder while the hub is still being created. */
function HubQRCode({ value, size = 132 }: { value: string | null; size?: number }) {
  const [dataUrl, setDataUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!value) {
      setDataUrl(null);
      return;
    }
    let cancelled = false;
    QRCode.toDataURL(value, { margin: 1, width: size, color: { dark: "#1A1E28", light: "#FFFFFF" } })
      .then(url => { if (!cancelled) setDataUrl(url); })
      .catch(() => { if (!cancelled) setDataUrl(null); });
    return () => { cancelled = true; };
  }, [value, size]);
  if (!value) {
    return <div className="grid animate-pulse place-items-center rounded-lg bg-[#EDE9FF]" style={{ width: size, height: size }} aria-hidden="true" />;
  }
  if (!dataUrl) {
    return <div className="grid animate-pulse place-items-center rounded-lg bg-[#EDE9FF]" style={{ width: size, height: size }} aria-hidden="true" />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={dataUrl} alt="QR code to join this hub" width={size} height={size} className="rounded-lg" />;
}

function QRBadge({ code }: { code: string | null }) {
  const joinUrl = code && typeof window !== "undefined" ? `${window.location.origin}/?hub=${encodeURIComponent(code)}` : null;
  return (
    <motion.div initial={{ opacity: 0, scale: 0.5, y: 14 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ duration: 0.42, ease: [0.22, 0.8, 0.2, 1], delay: 0.05 }} className="glass-panel absolute rounded-2xl p-2 shadow-sm">
      <div className="rounded-lg bg-white p-1.5"><HubQRCode value={joinUrl} size={104} /></div>
      <p className="mt-1 text-center text-[9px] font-semibold text-[#514779]">{code ?? "Connecting…"}</p>
    </motion.div>
  );
}

function CeremonyOverlay({ stage, position }: { stage: number; position: WorldPoint }) {
  if (stage <= 0 || stage >= 5) return null;
  return (
    <div className="pointer-events-none absolute z-40" style={{ left: position.x, top: position.y }}>
      {stage >= 1 && stage < 3 && <span className="plot-ripple size-40 -translate-x-1/2 -translate-y-1/2" />}
      {stage === 2 && <span className="plot-scaffold size-24 -translate-x-1/2 -translate-y-[86px]" />}
      {stage >= 2 &&
        stage < 3 &&
        Array.from({ length: 9 }).map((_, index) => {
          const angle = (index / 9) * Math.PI * 2;
          return (
            <span
              key={index}
              aria-hidden="true"
              className="particle absolute size-1.5"
              style={{ left: Math.cos(angle) * 46, top: Math.sin(angle) * 46, "--particle-color": ["#7C5CFF", "#FF61D6", "#35E0FF"][index % 3], "--particle-duration": "1.1s" } as React.CSSProperties}
            />
          );
        })}
    </div>
  );
}

export function CtrlPasteApp() {
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, zoom: 1 });
  const [initialized, setInitialized] = useState(false);
  const [ownHubPosition, setOwnHubPosition] = useState<WorldPoint | null>(null);
  const [ceremonyStage, setCeremonyStage] = useState(0);
  const [soundOn, setSoundOn] = useState(true);
  const [menu, setMenu] = useState<{ screen: { x: number; y: number }; world: WorldPoint } | null>(null);
  const [drawer, setDrawer] = useState<Drawer>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState("");
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [hubPanelOpen, setHubPanelOpen] = useState(false);
  const ceremonyTimers = useRef<number[]>([]);
  const deepLinkHandled = useRef(false);
  const connection = useHubConnection();

  const hasHub = ownHubPosition !== null;
  const isCreating = ceremonyStage > 0 && ceremonyStage < 5;

  const announce = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 3200);
  }, []);

  // Center the camera on a sensible starting area the first time we know the viewport size.
  useEffect(() => {
    if (initialized) return;
    setCamera(cameraCenteredOn(HOME_POINT, window.innerWidth, window.innerHeight));
    setInitialized(true);
  }, [initialized]);

  const clearCeremonyTimers = useCallback(() => {
    ceremonyTimers.current.forEach(id => window.clearTimeout(id));
    ceremonyTimers.current = [];
  }, []);

  const finishCeremony = useCallback(() => {
    clearCeremonyTimers();
    setCeremonyStage(5);
    if (soundOn) playChord([523.25, 659.25, 783.99]);
    announce("Your hub is live — share the QR code or code below.");
  }, [announce, clearCeremonyTimers, soundOn]);

  const startCeremony = useCallback(
    (world: WorldPoint) => {
      clearCeremonyTimers();
      setMenu(null);
      setOwnHubPosition(world);
      setCeremonyStage(1);
      CEREMONY_TIMINGS.forEach((delay, index) => {
        const targetStage = index + 2;
        const id = window.setTimeout(() => {
          setCeremonyStage(current => (current === 0 ? current : Math.max(current, targetStage)));
          if (targetStage === 5) finishCeremony();
        }, delay);
        ceremonyTimers.current.push(id);
      });
    },
    [clearCeremonyTimers, finishCeremony],
  );

  // Any keypress during the ceremony skips straight to the finished hub.
  useEffect(() => {
    if (!isCreating) return;
    const skip = () => finishCeremony();
    window.addEventListener("keydown", skip, { once: true });
    return () => window.removeEventListener("keydown", skip);
  }, [isCreating, finishCeremony]);

  useEffect(() => () => clearCeremonyTimers(), [clearCeremonyTimers]);

  const goToWorldPoint = useCallback((point: WorldPoint, zoom?: number) => {
    setCamera(current => cameraCenteredOn(point, window.innerWidth, window.innerHeight, zoom ?? current.zoom));
  }, []);

  const goToOwnHub = useCallback(() => {
    if (ownHubPosition) goToWorldPoint(ownHubPosition);
  }, [goToWorldPoint, ownHubPosition]);

  const handleZoom = useCallback((factor: number) => {
    setCamera(current => zoomAt(current, { x: window.innerWidth / 2, y: window.innerHeight / 2 }, current.zoom * factor));
  }, []);

  const beginHostFlow = useCallback(
    (world: WorldPoint) => {
      startCeremony(world);
      createHubRequest()
        .then(created => connection.connect(created.code, "host", "This device"))
        .catch(error => {
          announce(error instanceof Error ? error.message : "Couldn't reach the realtime backend. Check DATABASE_URL.");
        });
    },
    [announce, connection, startCeremony],
  );

  const beginJoinFlow = useCallback(
    async (rawCode: string) => {
      const code = normalizeHubCode(rawCode);
      if (!code) {
        setJoinError("Enter a hub code first.");
        return;
      }
      setJoining(true);
      setJoinError(null);
      try {
        await fetchHubRequest(code);
        connection.connect(code, "guest", "This device");
        setOwnHubPosition(HOME_POINT);
        setCeremonyStage(5);
        setDrawer(null);
        setJoinCode("");
        goToWorldPoint(HOME_POINT);
        announce(`Joined hub ${code}.`);
      } catch (error) {
        setJoinError(error instanceof Error ? error.message : "Couldn't join that hub.");
      } finally {
        setJoining(false);
      }
    },
    [announce, connection, goToWorldPoint],
  );

  // Support ?hub=CODE deep links so a scanned QR code joins automatically.
  useEffect(() => {
    if (deepLinkHandled.current) return;
    const code = new URLSearchParams(window.location.search).get("hub");
    if (!code) return;
    deepLinkHandled.current = true;
    beginJoinFlow(code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSendFiles = useCallback(
    async (files: File[]) => {
      await connection.sendFiles(files);
    },
    [connection],
  );

  const handleRetryTransfer = useCallback(
    async (transferId: string) => {
      try {
        await connection.retryTransfer(transferId);
      } catch (error) {
        announce(error instanceof Error ? error.message : "Couldn't retry that transfer.");
      }
    },
    [announce, connection],
  );

  // Drop any file(s) anywhere on the canvas to send them to the active hub.
  const handleCanvasDrop = useCallback(
    (files: File[]) => {
      if (!hasHub || connection.status !== "connected") {
        announce("Create or join a hub before sending files.");
        return;
      }
      handleSendFiles(files);
    },
    [announce, connection.status, handleSendFiles, hasHub],
  );

  // Paste (Ctrl/Cmd+V) an image or file from the clipboard anywhere in the app
  // -- browsers vary in which file kinds they expose via paste, so every
  // "file" clipboard item is accepted rather than only images.
  useEffect(() => {
    const handlePaste = (event: ClipboardEvent) => {
      if (!hasHub || connection.status !== "connected") return;
      const items = Array.from(event.clipboardData?.items ?? []);
      const files = items
        .filter(item => item.kind === "file")
        .map(item => item.getAsFile())
        .filter((file): file is File => Boolean(file));
      if (files.length) {
        event.preventDefault();
        handleSendFiles(files);
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [connection.status, handleSendFiles, hasHub]);

  const handleAction = useCallback(
    (action: RadialAction) => {
      const worldPoint = menu?.world ?? ownHubPosition ?? HOME_POINT;
      setMenu(null);
      switch (action) {
        case "Create Hub Here":
          beginHostFlow(worldPoint);
          return;
        case "Move My Hub Here":
          startCeremony(worldPoint);
          return;
        case "Go to My Hub":
        case "Open Hub":
          goToOwnHub();
          setHubPanelOpen(true);
          return;
        case "Show QR":
        case "Scan QR":
          setDrawer("qr");
          return;
        case "Join with Code":
        case "Join Another Hub":
        case "Copy Hub Code":
          setDrawer("code");
          return;
        case "Explore the World":
          announce("Pan and zoom around — anonymous hubs are sharing nearby.");
          return;
        case "What is this?":
          announce("CTRLPaste is a temporary world for moving files between your devices.");
          return;
        case "End Session":
          setOwnHubPosition(null);
          setCeremonyStage(0);
          announce("Your hub dissolved. Nothing was kept.");
          return;
        default:
          announce(`${action} is ready.`);
      }
    },
    [announce, beginHostFlow, goToOwnHub, menu, ownHubPosition, startCeremony],
  );

  const handleEmptyGroundInteract = useCallback(
    (screenPoint: { x: number; y: number }) => {
      const world = screenToWorld(screenPoint, camera);
      setMenu({ screen: screenPoint, world });
    },
    [camera],
  );

  const handleAnonymousHubClick = useCallback(
    (hubId: string) => {
      const hub = ANONYMOUS_HUBS.find(item => item.id === hubId);
      announce(`${hub?.name ?? "That hub"} is private — you can only watch it share.`);
    },
    [announce],
  );

  const radialContext = useMemo(() => {
    if (!menu) return "no-hub" as const;
    const nearOwn = ownHubPosition ? distance(menu.world, ownHubPosition) < HUB_PROXIMITY_RADIUS : false;
    return resolveRadialContext(hasHub, nearOwn);
  }, [hasHub, menu, ownHubPosition]);

  const ownHubForCanvas: OwnHub | null = ownHubPosition
    ? { position: ownHubPosition, creating: isCreating, status: isCreating ? "Building your hub" : "Ready to share" }
    : null;

  const activities = useMemo(() => ["A nearby hub sent a picture", "A new hub connected", "A clipboard pulse arrived", "A demo hub is sharing"], []);

  return (
    <div className="world-shell relative">
      <header className="relative z-30 flex items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
        <CtrlPasteLogo />
        <div className="glass-panel hidden items-center gap-7 rounded-[22px] px-6 py-3 lg:flex">
          <div className="flex items-center gap-3">
            <span className="size-3 rounded-full bg-[#22C55E] shadow-[0_0_0_4px_rgba(34,197,94,.13)]" />
            <div>
              <p className="text-sm font-semibold text-[#1A1E28]">Live transfer world</p>
              <p className="text-xs text-[#6B7280]">Private sharing, no accounts</p>
            </div>
          </div>
          <div className="h-8 w-px bg-[#E5E7EB]" />
          <p className="text-sm text-[#514779]"><strong className="text-lg text-[#1A1E28]">{ANONYMOUS_HUBS.length}</strong> hubs active</p>
        </div>
        <div className="flex items-center gap-2">
          <WorldButton variant="soft" className="size-11 !min-h-0 !px-0" onClick={() => setSoundOn(current => !current)}>
            {soundOn ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
            <span className="sr-only">Toggle sound</span>
          </WorldButton>
          <WorldButton variant="soft" className="size-11 !min-h-0 !px-0" onClick={() => announce("Click or tap an empty part of the world to open actions.")}>
            <MoreHorizontal className="size-5" />
            <span className="sr-only">Help</span>
          </WorldButton>
        </div>
      </header>

      <main className="relative z-10 grid gap-5 px-4 pb-5 sm:px-6 lg:grid-cols-[260px_minmax(0,1fr)_270px] lg:px-8">
        <aside className="hidden space-y-4 lg:block">
          <div className="glass-panel rounded-[26px] p-5">
            <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-[#5B3DE0]"><Sparkles className="size-4" />QUICK START</div>
            <h1 className="mt-5 text-[22px] leading-7 font-bold tracking-[-.035em] text-[#1A1E28]">Your private transfer world.</h1>
            <p className="mt-3 text-sm leading-6 text-[#645980]">Create a temporary hub, then share files, images, and clipboard text instantly.</p>
            <motion.div animate={{ rotate: [0, -2, 2, 0], y: [0, -3, 0] }} transition={{ duration: 4, repeat: Infinity }} className="my-4 flex justify-center">
              <CtrlPasteMark size={116} />
            </motion.div>
            <WorldButton className="w-full" onClick={() => (hasHub ? goToOwnHub() : beginHostFlow(HOME_POINT))}>
              <House className="size-4" />
              {hasHub ? "Open your hub" : "Set up hub here"}
            </WorldButton>
            <button type="button" onClick={() => setDrawer("code")} className="focus-ring mt-3 w-full text-xs font-medium text-[#625884] hover:text-[#5B3DE0]">or join an existing hub</button>
          </div>
          <nav className="glass-panel rounded-[26px] p-3" aria-label="World shortcuts">
            {[
              { icon: HeartHandshake, label: "Join a hub", action: "Join Another Hub" },
              { icon: FolderUp, label: "Receive files", action: "Open Hub" },
              { icon: Clipboard, label: "Send clipboard", action: "Send Clipboard" },
              { icon: Grid3X3, label: "Explore devices", action: "Explore the World" },
            ].map(item => {
              const Icon = item.icon;
              return (
                <button key={item.label} type="button" onClick={() => handleAction(item.action as RadialAction)} className="focus-ring flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-[#30255D] transition-colors hover:bg-white/65">
                  <Icon className="size-4 text-[#7C5CFF]" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </aside>

        <div className="relative">
          <WorldCanvas
            camera={camera}
            onCameraChange={setCamera}
            ownHub={ownHubForCanvas}
            onEmptyGroundInteract={handleEmptyGroundInteract}
            onHubClick={handleAnonymousHubClick}
            onOwnHubClick={() => {
              if (isCreating) {
                finishCeremony();
                return;
              }
              goToOwnHub();
              setHubPanelOpen(true);
            }}
            onDropFiles={handleCanvasDrop}
            extraChildren={
              ownHubPosition && (
                <>
                  <CeremonyOverlay stage={ceremonyStage} position={ownHubPosition} />
                  {ceremonyStage >= 4 && (
                    <div className="absolute z-40" style={{ left: ownHubPosition.x + 58, top: ownHubPosition.y + 20 }}>
                      <QRBadge code={connection.hub?.code ?? null} />
                    </div>
                  )}
                </>
              )
            }
          />
          <div className="pointer-events-none absolute inset-4 z-20 flex items-end justify-end">
            <div className="pointer-events-auto">
              <ZoomCompass camera={camera} onZoom={handleZoom} onHome={goToOwnHub} />
            </div>
          </div>
        </div>

        <aside className="hidden space-y-4 lg:block">
          <div className="glass-panel rounded-[26px] p-5">
            <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-[#5B3DE0]"><House className="size-4" />YOUR HUB</div>
            <h2 className="mt-3 text-center text-base font-bold text-[#1A1E28]">{hasHub ? "Your hub is live" : "No hub yet"}</h2>
            <p className="mt-1 text-center text-xs leading-5 text-[#645980]">
              {connection.status === "connecting" ? "Connecting to the realtime hub\u2026" : hasHub ? "Scan or share the code to invite a device." : "Create a private place to start sharing."}
            </p>
            <WorldButton className="mt-4 w-full" onClick={() => (hasHub ? setHubPanelOpen(true) : beginHostFlow(HOME_POINT))}>
              {hasHub ? <Send className="size-4" /> : <House className="size-4" />}
              {hasHub ? "Open hub panel" : "Create hub"}
            </WorldButton>
            {hasHub && (
              <WorldButton variant="soft" className="mt-2 w-full" onClick={() => setDrawer("qr")}>
                <QrCode className="size-4" />Show QR
              </WorldButton>
            )}
          </div>
          <div className="glass-panel rounded-[26px] p-5">
            <p className="text-xs font-bold tracking-wide text-[#5B3DE0]">HOW IT WORKS</p>
            <ol className="mt-4 space-y-3">
              {["Create or join a hub", "Share a code or scan QR", "Exchange privately"].map((step, index) => (
                <li key={step} className="flex gap-3 text-xs leading-5 text-[#514779]">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#EDE9FF] font-bold text-[#5B3DE0]">{index + 1}</span>
                  {step}
                </li>
              ))}
            </ol>
          </div>
          <div className="glass-panel rounded-[26px] p-5">
            <p className="text-xs font-bold tracking-wide text-[#5B3DE0]">WORLD PULSES</p>
            <div className="mt-3 space-y-3">
              {activities.map((activity, index) => (
                <div key={activity} className="flex items-center gap-2 text-xs text-[#514779]">
                  <span className="size-2 rounded-full" style={{ background: ["#7DFF9E", "#35E0FF", "#FF61D6", "#FFD166"][index] }} />
                  {activity}
                </div>
              ))}
            </div>
          </div>
        </aside>
      </main>

      <div className="pointer-events-none fixed right-4 bottom-4 left-4 z-20 flex justify-center lg:hidden">
        <div className="glass-panel pointer-events-auto flex w-full max-w-md items-center justify-around rounded-[22px] p-2">
          <WorldButton className="!min-h-10 flex-1 !rounded-[14px] !px-2 text-xs" onClick={() => (hasHub ? setHubPanelOpen(true) : beginHostFlow(HOME_POINT))}>
            <House className="size-4" />Hub
          </WorldButton>
          <WorldButton variant="ghost" className="!min-h-10 flex-1 !rounded-[14px] !px-2 text-xs" onClick={() => setDrawer("qr")}>
            <QrCode className="size-4" />Scan
          </WorldButton>
          <WorldButton variant="ghost" className="!min-h-10 flex-1 !rounded-[14px] !px-2 text-xs" onClick={() => handleAction("Send Clipboard")}>
            <Send className="size-4" />Share
          </WorldButton>
        </div>
      </div>

      <AnimatePresence>
        {menu && <RadialMenu position={menu.screen} context={radialContext} onClose={() => setMenu(null)} onAction={handleAction} />}
        {toast && (
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={{ duration: 0.2 }} className="glass-panel fixed top-24 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-[#30255D] shadow-sm">
            <Sparkles className="size-4 text-[#7C5CFF]" />
            {toast}
          </motion.div>
        )}
        {drawer && (
          <div className="fixed inset-0 z-[60] grid place-items-center bg-[#211848]/20 p-4 backdrop-blur-sm">
            <motion.div initial={{ opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.96 }} className="glass-panel w-full max-w-sm rounded-[28px] p-6 text-center">
              <button type="button" onClick={() => setDrawer(null)} className="focus-ring float-right grid size-9 place-items-center rounded-xl text-[#625884] hover:bg-white/70">
                ×<span className="sr-only">Close</span>
              </button>
              {drawer === "qr" ? (
                <>
                  <QrCode className="mx-auto size-9 text-[#7C5CFF]" />
                  <h2 className="mt-4 text-xl font-bold text-[#1A1E28]">Scan to join</h2>
                  <div className="mx-auto mt-5 grid w-44 place-items-center rounded-2xl bg-white p-4 shadow-xs">
                    <HubQRCode value={connection.hub?.code ? `${window.location.origin}/?hub=${encodeURIComponent(connection.hub.code)}` : null} size={144} />
                  </div>
                  <p className="mt-4 text-lg font-bold tracking-[.14em] text-[#30255D]">{connection.hub?.code ?? "—"}</p>
                  <p className="mt-2 text-sm text-[#645980]">A temporary code keeps this sharing session private.</p>
                </>
              ) : (
                <form
                  onSubmit={event => {
                    event.preventDefault();
                    beginJoinFlow(joinCode);
                  }}
                >
                  <Keyboard className="mx-auto size-9 text-[#7C5CFF]" />
                  <h2 className="mt-4 text-xl font-bold text-[#1A1E28]">Enter a hub code</h2>
                  <p className="mt-2 text-sm text-[#645980]">Ask the hub owner for their temporary code.</p>
                  <input
                    autoFocus
                    aria-label="Hub code"
                    placeholder="K3F9-7QRT"
                    value={joinCode}
                    onChange={event => setJoinCode(event.target.value)}
                    className="focus-ring mt-5 h-12 w-full rounded-[14px] border border-[#DCD6FF] bg-white/75 px-4 text-center text-sm font-semibold tracking-[.16em] text-[#30255D] outline-none placeholder:tracking-normal placeholder:text-[#A7A0C6]"
                  />
                  {joinError && <p className="mt-2 text-xs font-medium text-[#EF4444]">{joinError}</p>}
                  <WorldButton className="mt-3 w-full" onClick={() => beginJoinFlow(joinCode)}>
                    {joining ? "Joining\u2026" : "Join hub"}
                  </WorldButton>
                </form>
              )}
            </motion.div>
          </div>
        )}
        {hubPanelOpen && hasHub && (
          <HubPanel
            open={hubPanelOpen}
            onClose={() => setHubPanelOpen(false)}
            hubCode={connection.hub?.code ?? null}
            connectionStatus={connection.status}
            devices={connection.devices}
            transfers={connection.transfers}
            ownDeviceId={connection.deviceId}
            onSendFiles={handleSendFiles}
            onRetry={handleRetryTransfer}
            onCancel={connection.cancelTransfer}
            onPause={connection.pauseTransfer}
            onResume={connection.resumeTransfer}
            onDelete={connection.deleteTransfer}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
