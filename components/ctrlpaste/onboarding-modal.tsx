"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, House, QrCode, Send, Zap } from "lucide-react";
import { AVATARS, useNameRegistry, type Identity } from "@/lib/identity";
import { CtrlPasteMark } from "@/components/ctrlpaste/logo";
import { WorldButton } from "@/components/ctrlpaste/world-button";

const MAX_NAME = 20;

type Step = "welcome" | "identity" | "choose" | "tutorial";

// Three quick, tappable tips — the whole tour reads in well under 20 seconds.
const TUTORIAL = [
  { icon: House, title: "Tap to build", body: "Drop a hub anywhere in the world — it's your own private spot." },
  { icon: QrCode, title: "Scan to pair", body: "Point another device's camera at your QR code to connect instantly." },
  { icon: Send, title: "Drop to send", body: "Drag files onto the world and watch them fly across, device to device." },
];

const swap = {
  initial: { opacity: 0, y: 12 },
  animate: { opacity: 1, y: 0 },
  exit: { opacity: 0, y: -10 },
  transition: { duration: 0.28, ease: [0.22, 0.8, 0.2, 1] as const },
};

// Google's four-colour "G" inline — no extra dependency, matches their brand button.
function GoogleGlyph() {
  return (
    <svg viewBox="0 0 48 48" className="size-5" aria-hidden>
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.5 5.4 2.6 13.3l7.8 6.1C12.3 13.2 17.6 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9.1h12.4c-.5 2.9-2.1 5.3-4.6 6.9l7.1 5.5c4.1-3.8 6.5-9.4 6.5-16z" />
      <path fill="#FBBC05" d="M10.4 28.6c-.5-1.5-.8-3-.8-4.6s.3-3.1.8-4.6l-7.8-6.1C1 16.3 0 20 0 24s1 7.7 2.6 10.7l7.8-6.1z" />
      <path fill="#34A853" d="M24 48c6.2 0 11.4-2 15.2-5.5l-7.1-5.5c-2 1.3-4.6 2.1-8.1 2.1-6.4 0-11.7-3.7-13.6-9l-7.8 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  );
}

/**
 * First-time experience: animated welcome → pick a name → choose temporary vs
 * Google → tiny interactive tutorial → enter the world. On return visits
 * (firstVisit=false) or when editing an existing identity, the welcome and
 * tutorial are skipped so it stays a fast, single-screen name step.
 */
export function OnboardingModal({
  initial,
  firstVisit = false,
  onComplete,
  onGoogleChoice,
  onCancel,
  onReset,
}: {
  initial?: Identity | null;
  firstVisit?: boolean;
  onComplete: (identity: Identity) => void;
  onGoogleChoice?: (identity: Identity) => void;
  onCancel?: () => void;
  onReset?: () => void;
}) {
  const editing = !!initial;
  const [step, setStep] = useState<Step>(editing ? "identity" : firstVisit ? "welcome" : "identity");
  const [skipTour, setSkipTour] = useState(!firstVisit);
  const [username, setUsername] = useState(initial?.username ?? "");
  const [avatar, setAvatar] = useState(initial?.avatar ?? AVATARS[0]);
  const [slide, setSlide] = useState(0);

  const trimmed = username.trim();
  // Broadcast the name this session already owns so peers can't grab it either.
  const { isTaken, checkName } = useNameRegistry(initial?.username ?? "");
  // Editing your own identity: keeping your current name is always allowed.
  const isOwnName = !!initial && trimmed.toLowerCase() === initial.username.trim().toLowerCase();
  const nameTaken = trimmed.length > 0 && !isOwnName && isTaken(trimmed);
  const canEnter = trimmed.length > 0 && !nameTaken;
  const identity: Identity = { username: trimmed, avatar };

  const commitIdentity = () => {
    if (!canEnter) return;
    if (editing) return onComplete(identity); // editing is a one-screen save
    setStep("choose");
  };
  const continueTemporarily = () => (skipTour ? onComplete(identity) : setStep("tutorial"));
  const advanceTutorial = () => (slide < TUTORIAL.length - 1 ? setSlide(slide + 1) : onComplete(identity));

  const Tip = TUTORIAL[slide].icon;

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-[#211848]/25 p-4 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 10, scale: 0.96 }}
        transition={{ duration: 0.4, ease: [0.22, 0.8, 0.2, 1] }}
        className="glass-panel w-full max-w-md overflow-hidden rounded-[30px] p-7 text-center"
      >
        <AnimatePresence mode="wait">
          {step === "welcome" && (
            <motion.div key="welcome" {...swap}>
              <motion.div animate={{ rotate: [0, -2, 2, 0], y: [0, -4, 0] }} transition={{ duration: 4, repeat: Infinity }} className="flex justify-center">
                <CtrlPasteMark size={104} />
              </motion.div>
              <div className="mt-5 flex items-center justify-center gap-1.5 text-xs font-bold tracking-wide text-[#5B3DE0] dark:text-[#a794ff]">
                <Zap className="size-4" />WELCOME TO CTRLPASTE
              </div>
              <h2 className="mt-2 text-2xl font-bold tracking-[-.03em] text-[#1A1E28] dark:text-[#f2f4f8]">Move files between your devices, instantly.</h2>
              <p className="mt-2 text-sm leading-6 text-[#645980] dark:text-[#b3abcf]">A tiny private world for sending files, images and clipboard text — no accounts, nothing left behind.</p>
              <WorldButton className="mt-6 w-full" onClick={() => setStep("identity")}>
                <Zap className="size-4" />Get started
              </WorldButton>
              <button type="button" onClick={() => { setSkipTour(true); setStep("identity"); }} className="focus-ring mt-3 w-full text-xs font-medium text-[#625884] dark:text-[#b3abcf] hover:text-[#5B3DE0] dark:hover:text-[#a794ff]">
                Skip intro
              </button>
            </motion.div>
          )}

          {step === "identity" && (
            <motion.div key="identity" {...swap}>
              <motion.div animate={{ rotate: [0, -3, 3, 0], y: [0, -4, 0] }} transition={{ duration: 4, repeat: Infinity }} className="flex justify-center">
                <div className="grid size-[92px] place-items-center rounded-full bg-white/70 dark:bg-[#1a1e28]/70 text-5xl shadow-sm">{avatar}</div>
              </motion.div>
              <div className="mt-4 flex items-center justify-center gap-1.5 text-xs font-bold tracking-wide text-[#5B3DE0] dark:text-[#a794ff]">
                <Zap className="size-4" />INTRODUCE YOURSELF
              </div>
              <h2 className="mt-2 text-2xl font-bold tracking-[-.03em] text-[#1A1E28] dark:text-[#f2f4f8]">{trimmed ? `Hi, ${trimmed} 👋` : "Who's joining the world?"}</h2>
              <p className="mt-2 text-sm leading-6 text-[#645980] dark:text-[#b3abcf]">Pick a name and a face. Nothing is stored — it all vanishes when you leave, unless you choose to save it.</p>

              <label className="mt-5 block text-left">
                <span className="mb-1.5 block text-xs font-semibold text-[#30255D] dark:text-[#e8e3ff]">Username</span>
                <input
                  autoFocus
                  value={username}
                  maxLength={MAX_NAME}
                  onChange={event => { setUsername(event.target.value); checkName(event.target.value); }}
                  onKeyDown={event => { if (event.key === "Enter" && canEnter) commitIdentity(); }}
                  placeholder="e.g. PixelFox"
                  className={`focus-ring h-12 w-full rounded-[14px] border bg-white/75 dark:bg-[#1a1e28]/75 px-4 text-sm font-semibold text-[#30255D] dark:text-[#e8e3ff] outline-none placeholder:font-normal placeholder:text-[#A7A0C6] dark:placeholder:text-[#8b83ab] ${nameTaken ? "border-[#E4849F] dark:border-[#7a4a5e]" : "border-[#DCD6FF] dark:border-[#37325a]"}`}
                />
                {nameTaken && <span className="mt-1.5 block text-xs font-semibold text-[#B4457E] dark:text-[#d98cbe]">"{trimmed}" is already in use right now — pick another name.</span>}
              </label>

              <div className="mt-5 text-left">
                <span className="mb-2 block text-xs font-semibold text-[#30255D] dark:text-[#e8e3ff]">Choose an avatar</span>
                <div className="grid grid-cols-6 gap-2">
                  {AVATARS.map(option => (
                    <button
                      key={option}
                      type="button"
                      onClick={() => setAvatar(option)}
                      aria-pressed={avatar === option}
                      aria-label={`Avatar ${option}`}
                      className={`focus-ring grid aspect-square place-items-center rounded-2xl text-2xl transition-all hover:scale-105 ${avatar === option ? "bg-white dark:bg-[#1a1e28] shadow-sm ring-2 ring-[#7C5CFF]" : "bg-white/50 dark:bg-[#1a1e28]/50"}`}
                    >
                      {option}
                    </button>
                  ))}
                </div>
              </div>

              <WorldButton className="mt-6 w-full" disabled={!canEnter} onClick={commitIdentity}>
                <CtrlPasteMark size={22} />{editing ? "Save identity" : "Continue"}
              </WorldButton>
              {onCancel && <button type="button" onClick={onCancel} className="focus-ring mt-3 w-full text-xs font-medium text-[#625884] dark:text-[#b3abcf] hover:text-[#5B3DE0] dark:hover:text-[#a794ff]">Cancel</button>}
              {onReset && <button type="button" onClick={onReset} className="focus-ring mt-2 w-full text-xs font-medium text-[#B4457E] dark:text-[#d98cbe] hover:text-[#8A2E5F]">Reset identity &amp; start over</button>}
            </motion.div>
          )}

          {step === "choose" && (
            <motion.div key="choose" {...swap}>
              <div className="flex items-center justify-center gap-1.5 text-xs font-bold tracking-wide text-[#5B3DE0] dark:text-[#a794ff]">
                <Zap className="size-4" />HOW DO YOU WANT TO CONTINUE?
              </div>
              <h2 className="mt-2 text-2xl font-bold tracking-[-.03em] text-[#1A1E28] dark:text-[#f2f4f8]">Nice to meet you, {trimmed} 👋</h2>
              <p className="mt-2 text-sm leading-6 text-[#645980] dark:text-[#b3abcf]">Stay anonymous, or link a Google account so your name, hub and history come back next time.</p>

              <WorldButton className="mt-6 w-full" onClick={continueTemporarily}>
                <CtrlPasteMark size={22} />Continue temporarily
              </WorldButton>
              <p className="mt-1.5 text-xs text-[#8B80AE] dark:text-[#8b83ab]">Recommended — nothing is saved, everything is private.</p>

              {onGoogleChoice && (
                <button
                  type="button"
                  onClick={() => onGoogleChoice(identity)}
                  className="focus-ring mt-4 flex h-12 w-full items-center justify-center gap-2.5 rounded-[14px] border border-[#DCD6FF] dark:border-[#37325a] bg-white/85 dark:bg-[#1a1e28]/85 text-sm font-semibold text-[#30255D] dark:text-[#e8e3ff] transition-colors hover:bg-white dark:hover:bg-[#1a1e28]"
                >
                  <GoogleGlyph />Continue with Google
                </button>
              )}

              <button type="button" onClick={() => setStep("identity")} className="focus-ring mt-4 inline-flex items-center gap-1 text-xs font-medium text-[#625884] dark:text-[#b3abcf] hover:text-[#5B3DE0] dark:hover:text-[#a794ff]">
                <ArrowLeft className="size-3.5" />Back
              </button>
            </motion.div>
          )}

          {step === "tutorial" && (
            <motion.div key="tutorial" {...swap}>
              <div className="flex items-center justify-center gap-1.5 text-xs font-bold tracking-wide text-[#5B3DE0] dark:text-[#a794ff]">
                <Zap className="size-4" />QUICK TOUR
              </div>
              <AnimatePresence mode="wait">
                <motion.div key={slide} {...swap} className="mt-4">
                  <motion.div animate={{ y: [0, -6, 0] }} transition={{ duration: 2.4, repeat: Infinity }} className="mx-auto grid size-[92px] place-items-center rounded-full bg-white/70 dark:bg-[#1a1e28]/70 text-[#5B3DE0] dark:text-[#a794ff] shadow-sm">
                    <Tip className="size-10" />
                  </motion.div>
                  <h2 className="mt-4 text-2xl font-bold tracking-[-.03em] text-[#1A1E28] dark:text-[#f2f4f8]">{TUTORIAL[slide].title}</h2>
                  <p className="mt-2 text-sm leading-6 text-[#645980] dark:text-[#b3abcf]">{TUTORIAL[slide].body}</p>
                </motion.div>
              </AnimatePresence>

              <div className="mt-5 flex items-center justify-center gap-2">
                {TUTORIAL.map((_, index) => (
                  <button key={index} type="button" aria-label={`Go to tip ${index + 1}`} onClick={() => setSlide(index)} className={`h-2 rounded-full transition-all ${index === slide ? "w-6 bg-[#7C5CFF]" : "w-2 bg-[#DCD6FF] dark:bg-[#37325a]"}`} />
                ))}
              </div>

              <WorldButton className="mt-6 w-full" onClick={advanceTutorial}>
                {slide < TUTORIAL.length - 1 ? <>Next<Zap className="size-4" /></> : <><CtrlPasteMark size={22} />Enter the world</>}
              </WorldButton>
              <button type="button" onClick={() => onComplete(identity)} className="focus-ring mt-3 w-full text-xs font-medium text-[#625884] dark:text-[#b3abcf] hover:text-[#5B3DE0] dark:hover:text-[#a794ff]">Skip tour</button>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </div>
  );
}
