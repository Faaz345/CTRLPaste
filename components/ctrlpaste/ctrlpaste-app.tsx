"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import QRCode from "qrcode";
import { Clipboard, CloudUpload, FolderUp, Grid3X3, Heart, HeartHandshake, House, Keyboard, MoreHorizontal, QrCode, Send, Volume2, VolumeX, Zap } from "lucide-react";
import { CtrlPasteLogo, CtrlPasteMark } from "@/components/ctrlpaste/logo";
import { WorldButton } from "@/components/ctrlpaste/world-button";
import { WorldCanvas, ZoomCompass, type OwnHub } from "@/components/ctrlpaste/world-canvas";
import { RadialMenu, resolveRadialContext, type RadialAction } from "@/components/ctrlpaste/radial-menu";
import { HubPanel } from "@/components/ctrlpaste/hub-panel";
import { TransferFlights } from "@/components/ctrlpaste/transfer-flights";
import { HubConnections } from "@/components/ctrlpaste/hub-connections";
import { HUB_PROXIMITY_RADIUS, WORLD_HEIGHT, WORLD_WIDTH, cameraCenteredOn, clampCamera, distance, zoomAt, type Camera, type WorldPoint } from "@/lib/world";
import { HUB_FRAME_ZOOM } from "@/lib/world3d";
import { useWorldPresence, groupToken } from "@/lib/world-presence";
import { cn } from "@/lib/utils";
import { createHubRequest, fetchHubRequest } from "@/lib/hub-client";
import { normalizeHubCode } from "@/lib/codes";
import { useHubConnection } from "@/lib/use-hub-connection";
import { MAX_TRANSFER_BYTES } from "@/lib/transfer-protocol";
import { useIdentity } from "@/lib/identity";
import { useAccount } from "@/lib/use-account";
import { AccountModal } from "@/components/ctrlpaste/account-modal";
import { OnboardingModal } from "@/components/ctrlpaste/onboarding-modal";

type Drawer = "qr" | "code" | "support" | null;

/** Ceremony stages: 0 idle · 1 ripple · 2 scaffold · 3 rise · 4 flag/windows · 5 complete. */
const CEREMONY_TIMINGS = [150, 500, 900, 1150, 1400];
const HOME_POINT: WorldPoint = { x: WORLD_WIDTH / 2 - 100, y: WORLD_HEIGHT / 2 };

// A single shared AudioContext, created lazily on first sound. Reusing one context
// keeps click feedback cheap and avoids the browser's concurrent-context limit.
let sharedAudioContext: AudioContext | null = null;
function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioContextConstructor = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioContextConstructor) return null;
  if (!sharedAudioContext) sharedAudioContext = new AudioContextConstructor();
  if (sharedAudioContext.state === "suspended") void sharedAudioContext.resume();
  return sharedAudioContext;
}

function playChord(frequencies: number[]) {
  const audio = getAudioContext();
  if (!audio) return;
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

// Primitive single-note blip used to build every UI sound.
function playTone(
  frequency: number,
  { type = "triangle", peak = 0.045, duration = 0.1, delay = 0 }: { type?: OscillatorType; peak?: number; duration?: number; delay?: number } = {},
) {
  const audio = getAudioContext();
  if (!audio) return;
  const start = audio.currentTime + delay;
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();
  oscillator.frequency.value = frequency;
  oscillator.type = type;
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + duration + 0.02);
}

// A short C-major-pentatonic scale so distinct buttons ring out on distinct notes.
const CLICK_SCALE = [523.25, 587.33, 659.25, 783.99, 880.0, 987.77];

// Stable hash of a label → a repeatable note, so each button always sounds the same
// but different buttons sound different.
function hashLabel(label: string): number {
  let hash = 0;
  for (let i = 0; i < label.length; i += 1) hash = (hash * 31 + label.charCodeAt(i)) >>> 0;
  return hash;
}

// Site-wide UI press sound — varies by which control was pressed.
function playButtonSound(label: string) {
  const key = label.toLowerCase();
  // A few controls get their own signature sound.
  if (key.includes("support") || key.includes("donat")) {
    playTone(659.25, { peak: 0.04 });
    playTone(987.77, { peak: 0.04, delay: 0.07 });
    return;
  }
  if (key.includes("end session") || key.includes("dissolve")) {
    playTone(196, { type: "sine", peak: 0.05, duration: 0.22 });
    return;
  }
  if (key.includes("set up hub") || key.includes("create hub")) {
    playTone(523.25, { peak: 0.05 });
    playTone(783.99, { peak: 0.05, delay: 0.06 });
    return;
  }
  const frequency = CLICK_SCALE[hashLabel(label || "click") % CLICK_SCALE.length];
  playTone(frequency, { type: "triangle", peak: 0.045, duration: 0.11 });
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
    return <div className="grid animate-pulse place-items-center rounded-lg bg-[#EDE9FF] dark:bg-[#241f3a]" style={{ width: size, height: size }} aria-hidden="true" />;
  }
  if (!dataUrl) {
    return <div className="grid animate-pulse place-items-center rounded-lg bg-[#EDE9FF] dark:bg-[#241f3a]" style={{ width: size, height: size }} aria-hidden="true" />;
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={dataUrl} alt="QR code to join this hub" width={size} height={size} className="rounded-lg" />;
}

function QRBadge({ code }: { code: string | null }) {
  const joinUrl = code && typeof window !== "undefined" ? `${window.location.origin}/?hub=${encodeURIComponent(code)}` : null;
  return (
    <motion.div initial={{ opacity: 0, scale: 0.5, y: 14 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ duration: 0.42, ease: [0.22, 0.8, 0.2, 1], delay: 0.05 }} className="glass-panel absolute rounded-2xl p-2 shadow-sm">
      <div className="rounded-lg bg-white dark:bg-[#1a1e28] p-1.5"><HubQRCode value={joinUrl} size={104} /></div>
      <p className="mt-1 text-center text-[9px] font-semibold text-[#514779] dark:text-[#a49dc4]">{code ?? "Connecting…"}</p>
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
  // Weak-device guard: strip GPU-heavy effects (backdrop blur, glow particles,
  // blend-mode aurora, parallax) so low-end phones/laptops don't jank or crash.
  // Heuristic only — coarse pointer OR few cores OR little RAM. Runs once client-side.
  const [lowPower, setLowPower] = useState(false);
  useEffect(() => {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const fewCores = (nav.hardwareConcurrency ?? 8) <= 4;
    const lowRam = (nav.deviceMemory ?? 8) <= 4;
    const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    if (fewCores || lowRam || coarse) setLowPower(true);
  }, []);
  // 3D world map: off by default (heavier GPU load). Force-off on low-power
  // devices so they can't enable something that would lag/crash them.
  const [world3d, setWorld3d] = useState(false);
  // Day/night mood for the 3D diorama (moonlight, warm windows, lighthouse beam).
  const [night, setNight] = useState(false);
  // Bumped to ask the WebGL camera for a one-shot re-frame (Center / locate hub).
  // The 3D orbit controls otherwise fully own the view angle and never snap back.
  const [centerSignal, setCenterSignal] = useState(0);
  const toggle3d = useCallback(() => {
    if (lowPower) {
      setToast("3D map is off on low-power devices to keep things smooth.");
      window.setTimeout(() => setToast(null), 3200);
      return;
    }
    setWorld3d(prev => {
      const next = !prev;
      if (next) {
        setToast("3D world on — heavier on the GPU, may lag on low-end devices.");
        window.setTimeout(() => setToast(null), 3600);
      }
      return next;
    });
  }, [lowPower]);
  const ceremonyTimers = useRef<number[]>([]);
  const deepLinkHandled = useRef(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  // The real canvas element — the camera viewport. All app-level camera moves
  // must measure THIS, not window.inner*, or centering drifts on desktop where
  // sidebars/header shrink the canvas well below the window size.
  const worldViewportRef = useRef<HTMLElement | null>(null);
  const viewportSize = useCallback(() => {
    const rect = worldViewportRef.current?.getBoundingClientRect();
    return { width: rect?.width || window.innerWidth, height: rect?.height || window.innerHeight };
  }, []);
  const connection = useHubConnection();
  const { identity, ready: identityReady, save: saveIdentity, reset: resetIdentity } = useIdentity();
  const [editingIdentity, setEditingIdentity] = useState(false);
  const greetedFor = useRef<string | null>(null);

  // Whether to run the full welcome + tutorial. Persisted (UX flag only, no
  // identity/PII) so onboarding is skippable after the first visit.
  const [firstVisit, setFirstVisit] = useState(false);
  useEffect(() => {
    try { setFirstVisit(!window.localStorage.getItem("ctrlpaste:onboarded")); } catch { setFirstVisit(true); }
  }, []);
  const markOnboarded = useCallback(() => {
    try { window.localStorage.setItem("ctrlpaste:onboarded", "1"); } catch { /* storage unavailable */ }
    setFirstVisit(false);
  }, []);

  // ── Dev Mode (local development ONLY, never production) ──────────────────────
  // Enable with ?dev in the URL while NODE_ENV !== "production". Auto-creates a
  // demo identity and marks onboarding done so automated tests / local dev drop
  // straight into the world, skipping the welcome + introduce-yourself dialogs.
  // Guarded by the build-time env check so it is dead code in a production build.
  const devMode =
    process.env.NODE_ENV !== "production" &&
    typeof window !== "undefined" &&
    new URLSearchParams(window.location.search).has("dev");
  useEffect(() => {
    if (!devMode || !identityReady || identity) return;
    saveIdentity({ username: `Dev-${Math.floor(Math.random() * 1000)}`, avatar: "🦊" });
    markOnboarded();
  }, [devMode, identityReady, identity, saveIdentity, markOnboarded]);

  // Opt-in permanent account. Signed out = pure anonymous mode (the default).
  const account = useAccount();
  const [accountModalOpen, setAccountModalOpen] = useState(false);
  const restoredAccount = useRef(false);

  // A signed-in visitor gets their saved identity (and hub spot) back automatically.
  // Hubs are ephemeral (TTL + in-memory routing, wiped on server restart), so the
  // saved hubX/hubY only records WHERE the hub sits -- we must mint a fresh hub and
  // re-host at that spot, otherwise the building renders "live" with no backing
  // connection and the QR badge is stuck on "Connecting…" forever.
  useEffect(() => {
    if (!account.ready || !account.account || restoredAccount.current) return;
    restoredAccount.current = true;
    const saved = account.account;
    if (saved.username) saveIdentity({ username: saved.username, avatar: saved.avatar ?? "🙂" });
    if (typeof saved.hubX === "number" && typeof saved.hubY === "number") {
      const spot = { x: saved.hubX, y: saved.hubY };
      setOwnHubPosition(spot);
      setCeremonyStage(5);
      createHubRequest()
        .then(created => connection.connect(created.code, "host", saved.username ?? "This device"))
        .catch(() => {
          // Backend unreachable: leave the hub spot placed but surface the failure
          // rather than spinning on "Connecting…" indefinitely.
          setToast("Couldn't restore your hub. Reload to try again.");
          window.setTimeout(() => setToast(null), 3200);
        });
    }
  }, [account.ready, account.account, saveIdentity, connection]);

  // Signed in: persist identity edits and hub moves to the profile (debounced for drags).
  const lastSavedProfile = useRef<string | null>(null);
  useEffect(() => {
    if (!account.account || !identity) return;
    const snapshot = JSON.stringify({
      username: identity.username,
      avatar: identity.avatar,
      hubX: ownHubPosition?.x ?? null,
      hubY: ownHubPosition?.y ?? null,
    });
    if (snapshot === lastSavedProfile.current) return;
    const timer = setTimeout(() => {
      lastSavedProfile.current = snapshot;
      account.saveProfile({
        username: identity.username,
        avatar: identity.avatar,
        ...(ownHubPosition ? { hubX: ownHubPosition.x, hubY: ownHubPosition.y } : {}),
      }).catch(() => {});
    }, 600);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [account.account, identity, ownHubPosition]);

  // Signed in: register this device and archive completed transfers (metadata only).
  const recordedTransfers = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!account.account) return;
    fetch("/api/account", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "device", label: navigator.userAgent.includes("Mobile") ? "Mobile browser" : "Desktop browser" }),
    }).catch(() => {});
  }, [account.account]);

  // Derive only the NEW completions this render (not yet recorded).
  const newCompletions = useMemo(() => {
    if (!account.account) return [];
    return connection.transfers.filter(t => t.status === "complete" && !t.historical && !recordedTransfers.current.has(t.id));
  }, [account.account, connection.transfers]);

  // Fire ONCE per new completion, not on every render.
  useEffect(() => {
    if (newCompletions.length === 0) return;
    for (const t of newCompletions) {
      recordedTransfers.current.add(t.id);
      fetch("/api/account", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "record-transfer", id: t.id, kind: t.kind, fileName: t.fileName, mimeType: t.mimeType, byteSize: t.byteSize, direction: t.direction }),
      }).catch(() => {});
    }
  }, [newCompletions]);

  const hasHub = ownHubPosition !== null;
  const isCreating = ceremonyStage > 0 && ceremonyStage < 5;

  // Live world roster: announce our hub (once fully built) and see everyone else's.
  const presenceHub = useMemo(
    () =>
      ownHubPosition && !isCreating
        ? { position: ownHubPosition, name: identity?.username ?? "Someone", avatar: identity?.avatar ?? "🙂", hubCode: connection.hub?.code ?? null }
        : null,
    [ownHubPosition, isCreating, identity, connection.hub?.code],
  );
  const { peerHubs } = useWorldPresence(presenceHub);
  const liveHubCount = peerHubs.length + (presenceHub ? 1 : 0);
  // Peers in OUR hub session — the real endpoints for transfer packets.
  const ownGroup = groupToken(connection.hub?.code);
  const sameHubPeers = useMemo(() => (ownGroup ? peerHubs.filter(hub => hub.group === ownGroup) : []), [peerHubs, ownGroup]);

  const announce = useCallback((message: string) => {
    setToast(message);
    window.setTimeout(() => setToast(null), 3200);
  }, []);

  // Center the camera on a sensible starting area the first time we know the viewport size.
  useEffect(() => {
    if (initialized) return;
    const { width, height } = viewportSize();
    setCamera(clampCamera(cameraCenteredOn(HOME_POINT, width, height), width, height));
    setInitialized(true);
  }, [initialized, viewportSize]);

  // Greet a returning visitor once per session, once their identity has loaded.
  useEffect(() => {
    if (!identity || greetedFor.current === identity.username) return;
    greetedFor.current = identity.username;
    announce(`Welcome back, ${identity.username} 👋`);
  }, [identity, announce]);

  // Site-wide UI click sound: one capture-phase listener plays a short tone when any
  // button, link, or interactive control is pressed. The tone varies per control so
  // different buttons sound different. Respects the sound toggle.
  useEffect(() => {
    if (!soundOn) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      const control = target?.closest('button, a, [role="button"], input[type="file"], label');
      if (!control) return;
      const label =
        control.getAttribute("aria-label") ||
        control.getAttribute("title") ||
        control.textContent?.trim() ||
        "click";
      playButtonSound(label);
    };
    window.addEventListener("pointerdown", handlePointerDown, true);
    return () => window.removeEventListener("pointerdown", handlePointerDown, true);
  }, [soundOn]);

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
    const { width, height } = viewportSize();
    setCamera(current => clampCamera(cameraCenteredOn(point, width, height, zoom ?? current.zoom), width, height));
  }, [viewportSize]);

  const goToOwnHub = useCallback(() => {
    if (ownHubPosition) goToWorldPoint(ownHubPosition, HUB_FRAME_ZOOM);
    setCenterSignal(s => s + 1); // explicit re-frame request for the 3D camera
  }, [goToWorldPoint, ownHubPosition]);

  // Explicit "Center Camera": frame the hub if the user has one, else the island
  // home point. Always bumps centerSignal so 3D re-frames on demand (and only then).
  const centerCamera = useCallback(() => {
    goToWorldPoint(ownHubPosition ?? HOME_POINT, HUB_FRAME_ZOOM);
    setCenterSignal(s => s + 1);
  }, [goToWorldPoint, ownHubPosition]);

  const handleZoom = useCallback((factor: number) => {
    const { width, height } = viewportSize();
    setCamera(current => clampCamera(zoomAt(current, { x: width / 2, y: height / 2 }, current.zoom * factor), width, height));
  }, [viewportSize]);

  const beginHostFlow = useCallback(
    (world: WorldPoint) => {
      startCeremony(world);
      createHubRequest()
        .then(created => connection.connect(created.code, "host", identity?.username ?? "This device"))
        .catch(error => {
          announce(error instanceof Error ? error.message : "Couldn't reach the realtime backend. Check DATABASE_URL.");
        });
    },
    [announce, connection, startCeremony, identity],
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
        connection.connect(code, "guest", identity?.username ?? "This device");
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
    [announce, connection, goToWorldPoint, identity],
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

  // Radial-menu "Paste Clipboard": pull an image/file from the async Clipboard API
  // and send it. Text clipboard has no file payload, so we tell the user gently.
  const pasteFromClipboard = useCallback(async () => {
    if (!hasHub || connection.status !== "connected") {
      announce("Create or join a hub before pasting.");
      return;
    }
    try {
      const items = (await navigator.clipboard?.read?.()) ?? [];
      const files: File[] = [];
      for (const item of items) {
        const type = item.types.find(candidate => candidate !== "text/plain");
        if (!type) continue;
        const blob = await item.getType(type);
        files.push(new File([blob], `pasted-${Date.now()}.${type.split("/")[1] ?? "bin"}`, { type }));
      }
      if (files.length) handleSendFiles(files);
      else announce("Nothing to paste — copy an image or file first, then try again.");
    } catch {
      announce("Clipboard access was blocked. Use Ctrl/Cmd+V instead.");
    }
  }, [announce, connection.status, handleSendFiles, hasHub]);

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
        case "Cancel":
          return;
        case "Join Existing Hub":
          setDrawer("code");
          return;
        case "Send Files":
          if (!hasHub || connection.status !== "connected") {
            announce("Create or join a hub before sending files.");
            return;
          }
          fileInputRef.current?.click();
          return;
        case "Paste Clipboard":
          void pasteFromClipboard();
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
          announce("Pan and zoom around — every hub you see is a real person online right now.");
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
    [announce, beginHostFlow, connection.status, goToOwnHub, hasHub, menu, ownHubPosition, pasteFromClipboard, startCeremony],
  );

  const handleOpenRadialMenu = useCallback(
    (payload: { screen: { x: number; y: number }; clientX: number; clientY: number; world: WorldPoint }) => {
      // `world` is resolved by the canvas so it stays correct whether the plane is
      // flat or tilted (3D mode); `clientX/Y` place the fixed menu under the cursor.
      setMenu({ screen: { x: payload.clientX, y: payload.clientY }, world: payload.world });
      if (soundOn) playChord([440, 587.33, 880]);
    },
    [soundOn],
  );

  const handleAnonymousHubClick = useCallback(
    (hubId: string) => {
      const hub = peerHubs.find(item => item.id === hubId);
      announce(`${hub?.name ?? "That hub"} is private — ask them for their code or QR to join.`);
    },
    [announce, peerHubs],
  );

  const radialContext = useMemo(() => {
    if (!menu) return "empty-space" as const;
    const nearOwn = ownHubPosition ? distance(menu.world, ownHubPosition) < HUB_PROXIMITY_RADIUS : false;
    return resolveRadialContext(hasHub, nearOwn);
  }, [hasHub, menu, ownHubPosition]);

  const ownHubForCanvas: OwnHub | null = ownHubPosition
    ? { position: ownHubPosition, creating: isCreating, status: isCreating ? "Building your hub" : "Ready to share", avatar: identity?.avatar, name: identity?.username }
    : null;

  return (
    <MotionConfig reducedMotion="user">
    <div className={cn("world-shell relative lg:flex lg:h-dvh lg:flex-col", lowPower && "low-power", night && "dark")}>
      <input
        ref={fileInputRef}
        type="file"
        multiple
        className="sr-only"
        onChange={event => {
          const files = Array.from(event.target.files ?? []);
          if (files.length) handleSendFiles(files);
          event.target.value = "";
        }}
      />
      <header className="relative z-30 flex items-center justify-between px-4 py-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <CtrlPasteLogo />
          {identity && (
            <button
              type="button"
              onClick={() => setEditingIdentity(true)}
              title="Change identity"
              className="group glass-panel glass-sheen hover-lift focus-ring flex items-center gap-2 rounded-full py-1.5 pr-3 pl-1.5"
            >
              <span className="grid size-8 place-items-center rounded-full bg-white/70 dark:bg-[#1a1e28]/70 text-lg transition-transform duration-200 group-hover:scale-110">{identity.avatar}</span>
              <span className="max-w-[9rem] truncate text-sm font-semibold text-[#30255D] dark:text-[#e8e3ff]">{identity.username}</span>
            </button>
          )}
        </div>
        <div className="glass-panel hidden items-center gap-7 rounded-[22px] px-6 py-3 lg:flex">
          <div className="flex items-center gap-3">
            <span className="pulse-dot size-3 rounded-full bg-[#22C55E] shadow-[0_0_0_4px_rgba(34,197,94,.13)]" />
            <div>
              <p className="text-sm font-semibold text-[#1A1E28] dark:text-[#f2f4f8]">Live transfer world</p>
              <p className="text-xs text-[#6B7280] dark:text-[#9ca3af]">Private sharing, no accounts</p>
            </div>
            <span
              title="CTRLPaste is actively improving. Your feedback helps shape future releases."
              className="glass-sheen ml-1 inline-flex cursor-default items-center gap-1 rounded-full border border-[#DCD2FF] dark:border-[#2a2447] bg-white/60 dark:bg-[#1a1e28]/60 px-2.5 py-1 text-xs font-bold text-[#5B3DE0] dark:text-[#a794ff] shadow-[0_4px_12px_rgba(124,92,255,.12)]"
            >
              🧪 Public Beta
            </span>
          </div>
          <div className="h-8 w-px bg-[#E5E7EB] dark:bg-[#2a2f3a]" />
          <p className="text-sm text-[#514779] dark:text-[#a49dc4]"><strong className="text-lg text-[#1A1E28] dark:text-[#f2f4f8]">{liveHubCount}</strong> {liveHubCount === 1 ? "hub" : "hubs"} online</p>
          <button
            type="button"
            onClick={() => setDrawer("support")}
            title="Support CTRLPaste"
            className="hover-lift focus-ring group inline-flex items-center gap-1.5 rounded-full border border-[#F3C6E4] dark:border-[#4a2f45] bg-[linear-gradient(135deg,#FFF0FA,#F5EEFF)] dark:bg-[linear-gradient(135deg,#2d1f2c,#241f3a)] px-3 py-1.5 text-xs font-bold text-[#C2379B] dark:text-[#f08fce] transition-colors"
          >
            <Heart className="size-3.5 fill-[#FF61D6] text-[#FF61D6] transition-transform duration-200 group-hover:scale-110" />
            Support
          </button>
        </div>
        <div className="flex items-center gap-2">
          {account.ready && (
            account.account ? (
              <button
                type="button"
                onClick={() => {
                  const email = account.account?.email ?? "";
                  account.logout().then(() => {
                    restoredAccount.current = false;
                    announce(`Signed out of ${email} — you're anonymous again.`);
                  });
                }}
                title={`Signed in as ${account.account.email} — click to sign out`}
                className="glass-panel hover-lift focus-ring hidden items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold text-[#30255D] dark:text-[#e8e3ff] sm:flex"
              >
                <CloudUpload className="size-4 text-[#22C55E]" />
                <span className="max-w-[8rem] truncate">{account.account.email}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAccountModalOpen(true)}
                title="Optional: save your name, hub and history"
                className="glass-panel hover-lift focus-ring hidden items-center gap-1.5 rounded-full px-3 py-2 text-xs font-semibold text-[#5B3DE0] dark:text-[#a794ff] sm:flex"
              >
                <CloudUpload className="size-4" />Save my world
              </button>
            )
          )}
          <WorldButton variant="soft" className="size-11 !min-h-0 !px-0" onClick={() => setSoundOn(current => !current)}>
            {soundOn ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
            <span className="sr-only">Toggle sound</span>
          </WorldButton>
          <WorldButton variant="soft" className="size-11 !min-h-0 !px-0" onClick={() => announce("Right-click (or tap) an empty part of the world to open actions.")}>
            <MoreHorizontal className="size-5" />
            <span className="sr-only">Help</span>
          </WorldButton>
        </div>
      </header>

      <main className="relative z-10 grid gap-5 px-4 pb-5 sm:px-6 lg:min-h-0 lg:flex-1 lg:grid-cols-[260px_minmax(0,1fr)_270px] lg:grid-rows-[minmax(0,1fr)] lg:px-8">
        <aside className="hidden space-y-4 lg:block lg:min-h-0 lg:overflow-y-auto">
          <div className="glass-panel glass-sheen rounded-[26px] p-5">
            <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-[#5B3DE0] dark:text-[#a794ff]"><Zap className="size-4" />QUICK START</div>
            <h1 className="mt-5 text-[22px] leading-7 font-bold tracking-[-.035em] text-[#1A1E28] dark:text-[#f2f4f8]">Your private transfer world.</h1>
            <p className="mt-3 text-sm leading-6 text-[#645980] dark:text-[#b3abcf]">Create a temporary hub, then share files, images, and clipboard text instantly.</p>
            <motion.div animate={{ rotate: [0, -2, 2, 0], y: [0, -3, 0] }} transition={{ duration: 4, repeat: Infinity }} className="my-4 flex justify-center">
              <CtrlPasteMark size={116} />
            </motion.div>
            <WorldButton className="w-full" onClick={() => (hasHub ? goToOwnHub() : beginHostFlow(HOME_POINT))}>
              <House className="size-4" />
              {hasHub ? "Open your hub" : "Set up hub here"}
            </WorldButton>
            <button type="button" onClick={() => setDrawer("code")} className="focus-ring mt-3 w-full text-xs font-medium text-[#625884] dark:text-[#b3abcf] hover:text-[#5B3DE0] dark:hover:text-[#a794ff]">or join an existing hub</button>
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
                <button key={item.label} type="button" onClick={() => handleAction(item.action as RadialAction)} className="group focus-ring flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-[#30255D] dark:text-[#e8e3ff] transition-colors hover:bg-white/65 dark:hover:bg-[#1a1e28]/65">
                  <Icon className="size-4 text-[#7C5CFF] dark:text-[#b9a5ff] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:scale-110" />
                  {item.label}
                </button>
              );
            })}
          </nav>
          <button type="button" onClick={() => setDrawer("support")} title="Support to unlock higher limits" className="glass-panel hover-lift focus-ring flex w-full items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left">
            <span className="text-xs leading-4 text-[#645980] dark:text-[#b3abcf]">Beta limit <span className="font-semibold text-[#5B3DE0] dark:text-[#a794ff]">{Math.round(MAX_TRANSFER_BYTES / (1024 * 1024 * 1024))} GB</span>/file</span>
            <span className="inline-flex items-center gap-1 text-xs font-bold text-[#C2379B] dark:text-[#f08fce]"><Heart className="size-3.5" />Support</span>
          </button>
        </aside>

        <div className="relative min-h-0">
          <WorldCanvas
            camera={camera}
            onCameraChange={setCamera}
            viewportRef={worldViewportRef}
            tilt3d={false}
            webgl={world3d && !lowPower}
            night={night}
            centerSignal={centerSignal}
            ownHub={ownHubForCanvas}
            peerHubs={peerHubs}
            onOpenRadialMenu={handleOpenRadialMenu}
            onHubClick={handleAnonymousHubClick}
            onOwnHubClick={() => {
              if (isCreating) {
                finishCeremony();
                return;
              }
              goToOwnHub();
              setHubPanelOpen(true);
            }}
            onOwnHubMove={isCreating ? undefined : setOwnHubPosition}
            onDropFiles={handleCanvasDrop}
            overlays3d={{
              ownPoint: presenceHub?.position ?? null,
              ownGroup,
              peers: peerHubs,
              transfers: connection.transfers,
              ownDeviceId: connection.deviceId,
              ownHubPosition,
              sameHubPeers,
              ceremonyStage,
              hubCode: connection.hub?.code ?? null,
            }}
            extraChildren={
              <>
                <HubConnections ownPoint={presenceHub?.position ?? null} ownGroup={ownGroup} peers={peerHubs} />
                {ownHubPosition && (
                  <>
                    <CeremonyOverlay stage={ceremonyStage} position={ownHubPosition} />
                    <TransferFlights transfers={connection.transfers} ownDeviceId={connection.deviceId} ownHub={ownHubPosition} peerHubs={sameHubPeers} />
                    {ceremonyStage >= 4 && (
                      <div className="absolute z-40" style={{ left: ownHubPosition.x + 58, top: ownHubPosition.y + 20 }}>
                        <QRBadge code={connection.hub?.code ?? null} />
                      </div>
                    )}
                  </>
                )}
              </>
            }
          />
          <div className="pointer-events-none absolute inset-4 z-20 flex items-end justify-end">
            <div className="pointer-events-auto">
              <ZoomCompass camera={camera} onZoom={handleZoom} onHome={centerCamera} is3d={world3d} on3dToggle={lowPower ? undefined : toggle3d} night={night} onNightToggle={() => setNight(n => !n)} />
            </div>
          </div>
        </div>

        <aside className="hidden space-y-4 lg:block">
          <div className="glass-panel glass-sheen rounded-[26px] p-5">
            <div className="flex items-center gap-2 text-xs font-bold tracking-wide text-[#5B3DE0] dark:text-[#a794ff]"><House className="size-4" />YOUR HUB</div>
            <h2 className="mt-3 text-center text-base font-bold text-[#1A1E28] dark:text-[#f2f4f8]">{hasHub ? "Your hub is live" : "No hub yet"}</h2>
            <p className="mt-1 text-center text-xs leading-5 text-[#645980] dark:text-[#b3abcf]">
              {connection.status === "connecting" ? <span className="shimmer-text font-semibold">Connecting to the realtime hub\u2026</span> : hasHub ? "Scan or share the code to invite a device." : "Create a private place to start sharing."}
            </p>
            {hasHub ? (
              <WorldButton className="mt-4 w-full" onClick={() => { goToOwnHub(); setHubPanelOpen(true); }}>
                <Send className="size-4" />See your hub
              </WorldButton>
            ) : (
              <p className="mt-4 rounded-2xl bg-white/45 dark:bg-[#1a1e28]/45 px-3 py-2.5 text-center text-xs leading-5 text-[#645980] dark:text-[#b3abcf]">
                Use <span className="font-semibold text-[#5B3DE0] dark:text-[#a794ff]">Set up hub here</span> on the left, or right-click the world to create one.
              </p>
            )}
            {hasHub && (
              <WorldButton variant="soft" className="mt-2 w-full" onClick={() => setDrawer("qr")}>
                <QrCode className="size-4" />Show QR
              </WorldButton>
            )}
          </div>
          <div className="glass-panel rounded-[26px] p-5">
            <p className="text-xs font-bold tracking-wide text-[#5B3DE0] dark:text-[#a794ff]">HOW IT WORKS</p>
            <ol className="mt-4 space-y-3">
              {["Create or join a hub", "Share a code or scan QR", "Exchange privately"].map((step, index) => (
                <li key={step} className="flex gap-3 text-xs leading-5 text-[#514779] dark:text-[#a49dc4]">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full bg-[#EDE9FF] dark:bg-[#241f3a] font-bold text-[#5B3DE0] dark:text-[#a794ff]">{index + 1}</span>
                  {step}
                </li>
              ))}
            </ol>
          </div>
          <div className="glass-panel rounded-[26px] p-5">
            <p className="text-xs font-bold tracking-wide text-[#5B3DE0] dark:text-[#a794ff]">WORLD RIGHT NOW</p>
            <div className="mt-3 space-y-3">
              {liveHubCount === 0 && <p className="text-xs leading-5 text-[#645980] dark:text-[#b3abcf]">The world is quiet — create a hub to light it up.</p>}
              {presenceHub && (
                <div className="flex items-center gap-2 text-xs text-[#514779] dark:text-[#a49dc4]">
                  <span className="size-2 rounded-full bg-[#7DFF9E]" />
                  {identity?.username ?? "You"} (you) is online
                </div>
              )}
              {peerHubs.slice(0, 6).map(hub => (
                <div key={hub.id} className="flex items-center gap-2 text-xs text-[#514779] dark:text-[#a49dc4]">
                  <span className="size-2 rounded-full bg-[#35E0FF]" />
                  {hub.avatar} {hub.name} is online
                </div>
              ))}
              {peerHubs.length > 6 && <p className="text-xs text-[#645980] dark:text-[#b3abcf]">+{peerHubs.length - 6} more hubs online</p>}
            </div>
          </div>
        </aside>
      </main>

      <footer className="relative z-10 flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 px-4 pb-[76px] text-center sm:px-6 lg:px-8 lg:pb-3">
        <p className="text-xs font-medium text-[#6B7280] dark:text-[#9ca3af]">🧪 CTRLPaste Public Beta — Help us improve by reporting bugs and sharing feedback.</p>
        <button type="button" onClick={() => setDrawer("support")} className="focus-ring inline-flex items-center gap-1 rounded-full text-xs font-bold text-[#C2379B] dark:text-[#f08fce] hover:text-[#FF61D6]">
          <Heart className="size-3 fill-[#FF61D6] text-[#FF61D6]" />Support
        </button>
      </footer>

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
          <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 12 }} transition={{ duration: 0.2 }} className="glass-panel fixed top-24 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-[#30255D] dark:text-[#e8e3ff] shadow-sm">
            <Zap className="size-4 text-[#7C5CFF] dark:text-[#b9a5ff]" />
            {toast}
          </motion.div>
        )}
        {drawer && (
          <div className="fixed inset-0 z-[60] grid place-items-center bg-[#211848]/20 p-4 backdrop-blur-sm">
            <motion.div initial={{ opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.96 }} className="glass-panel w-full max-w-sm rounded-[28px] p-6 text-center">
              <button type="button" onClick={() => setDrawer(null)} className="focus-ring float-right grid size-9 place-items-center rounded-xl text-[#625884] dark:text-[#b3abcf] hover:bg-white/70 dark:hover:bg-[#1a1e28]/70">
                ×<span className="sr-only">Close</span>
              </button>
              {drawer === "qr" ? (
                <>
                  <QrCode className="mx-auto size-9 text-[#7C5CFF] dark:text-[#b9a5ff]" />
                  <h2 className="mt-4 text-xl font-bold text-[#1A1E28] dark:text-[#f2f4f8]">Scan to join</h2>
                  <div className="mx-auto mt-5 grid w-44 place-items-center rounded-2xl bg-white p-4 shadow-xs">
                    <HubQRCode value={connection.hub?.code ? `${window.location.origin}/?hub=${encodeURIComponent(connection.hub.code)}` : null} size={144} />
                  </div>
                  <p className="mt-4 text-lg font-bold tracking-[.14em] text-[#30255D] dark:text-[#e8e3ff]">{connection.hub?.code ?? "—"}</p>
                  <p className="mt-2 text-sm text-[#645980] dark:text-[#b3abcf]">A temporary code keeps this sharing session private.</p>
                </>
              ) : drawer === "support" ? (
                <>
                  <div className="mx-auto grid size-12 place-items-center rounded-2xl bg-[linear-gradient(135deg,#FFF0FA,#F5EEFF)] dark:bg-[linear-gradient(135deg,#2a1f2e,#1f1a30)]">
                    <Heart className="size-6 fill-[#FF61D6] text-[#FF61D6]" />
                  </div>
                  <h2 className="mt-4 text-xl font-bold text-[#1A1E28] dark:text-[#f2f4f8]">Support CTRLPaste</h2>
                  <p className="mt-2 text-sm font-semibold text-[#5B3DE0] dark:text-[#a794ff]">Built by one developer. Free forever. No ads. No subscriptions.</p>
                  <p className="mt-3 text-left text-sm leading-6 text-[#645980] dark:text-[#b3abcf]">
                    CTRLPaste is built and maintained by a single independent developer. If it has saved you time or made sharing files easier, consider supporting future development. Your support helps pay for server hosting, new features, AI development, infrastructure, and keeping CTRLPaste free for everyone. Every contribution helps ❤️.
                  </p>
                  <div className="mt-5 space-y-2.5">
                    <a
                      href="https://rzp.io/rzp/xV3GRYq2"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="focus-ring inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[16px] border border-[#6844F0] bg-[linear-gradient(135deg,#9A7BFF,#7047F4)] px-4 text-sm font-semibold text-white shadow-[0_8px_0_#5134B7,0_13px_22px_rgba(91,57,208,.28)] transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_10px_0_#5134B7,0_16px_25px_rgba(91,57,208,.3)] active:translate-y-1 active:shadow-[0_3px_0_#5134B7]"
                    >
                      🇮🇳 Support with UPI
                    </a>
                    <a
                      href="https://ko-fi.com/s/c64efd4457"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="focus-ring inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-[16px] border border-white/80 dark:border-white/10 bg-white/68 dark:bg-[#1a1e28]/68 px-4 text-sm font-semibold text-[#30255D] dark:text-[#e8e3ff] shadow-[0_7px_16px_rgba(74,56,130,.12)] transition-[transform,box-shadow,background-color] duration-200 hover:bg-white dark:hover:bg-[#1a1e28]"
                    >
                      🌍 Support Internationally
                    </a>
                  </div>
                </>
              ) : (
                <form
                  onSubmit={event => {
                    event.preventDefault();
                    beginJoinFlow(joinCode);
                  }}
                >
                  <Keyboard className="mx-auto size-9 text-[#7C5CFF] dark:text-[#b9a5ff]" />
                  <h2 className="mt-4 text-xl font-bold text-[#1A1E28] dark:text-[#f2f4f8]">Enter a hub code</h2>
                  <p className="mt-2 text-sm text-[#645980] dark:text-[#b3abcf]">Ask the hub owner for their temporary code.</p>
                  <input
                    autoFocus
                    aria-label="Hub code"
                    placeholder="K3F9-7QRT"
                    value={joinCode}
                    onChange={event => setJoinCode(event.target.value)}
                    className="focus-ring mt-5 h-12 w-full rounded-[14px] border border-[#DCD6FF] dark:border-[#37325a] bg-white/75 dark:bg-[#1a1e28]/75 px-4 text-center text-sm font-semibold tracking-[.16em] text-[#30255D] dark:text-[#e8e3ff] outline-none placeholder:tracking-normal placeholder:text-[#A7A0C6] dark:placeholder:text-[#8b83ab]"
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

      <AnimatePresence>
        {identityReady && account.ready && !(account.account?.username && !identity) && (!identity || editingIdentity) && (
          <OnboardingModal
            initial={identity}
            firstVisit={firstVisit && !identity}
            onCancel={identity ? () => setEditingIdentity(false) : undefined}
            onReset={identity ? () => { resetIdentity(); setEditingIdentity(false); announce("Identity reset — introduce yourself again."); } : undefined}
            onComplete={next => {
              saveIdentity(next);
              setEditingIdentity(false);
              markOnboarded();
            }}
            onGoogleChoice={next => {
              saveIdentity(next);
              markOnboarded();
              setAccountModalOpen(true);
            }}
          />
        )}
        {accountModalOpen && (
          <AccountModal
            identity={identity}
            onClose={() => setAccountModalOpen(false)}
            onEmail={async (authMode, email, password) => {
              const user = authMode === "signup" ? await account.signupEmail(email, password, identity) : await account.loginEmail(email, password);
              setAccountModalOpen(false);
              if (user?.username && authMode === "login") saveIdentity({ username: user.username, avatar: user.avatar ?? "🙂" });
              if (authMode === "login" && typeof user?.hubX === "number" && typeof user?.hubY === "number") {
                setOwnHubPosition({ x: user.hubX, y: user.hubY });
                setCeremonyStage(5);
              }
              announce(authMode === "signup" ? "Account created — your world is now saved. ☁️" : "Welcome back — your world is restored. ☁️");
            }}
            onGoogle={async credential => {
              const user = await account.loginGoogle(credential, identity);
              setAccountModalOpen(false);
              if (user?.username && !identity) saveIdentity({ username: user.username, avatar: user.avatar ?? "🙂" });
              if (typeof user?.hubX === "number" && typeof user?.hubY === "number" && !ownHubPosition) {
                setOwnHubPosition({ x: user.hubX, y: user.hubY });
                setCeremonyStage(5);
              }
              announce("Signed in with Google — your world is now saved. ☁️");
            }}
          />
        )}
      </AnimatePresence>
    </div>
    </MotionConfig>
  );
}
