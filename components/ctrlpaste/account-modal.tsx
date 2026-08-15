"use client";

import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { Cloud, Eye, EyeOff, LogIn, Mail, UserPlus } from "lucide-react";
import { WorldButton } from "@/components/ctrlpaste/world-button";
import type { Identity } from "@/lib/identity";

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: { client_id: string; callback: (response: { credential: string }) => void }) => void;
          renderButton: (parent: HTMLElement, options: Record<string, unknown>) => void;
        };
      };
    };
  }
}

/**
 * Opt-in "Continue with Google or Email" modal. Never shown automatically —
 * anonymous mode stays the default; this only opens from the account button.
 */
export function AccountModal({
  identity,
  onClose,
  onEmail,
  onGoogle,
}: {
  identity: Identity | null;
  onClose: () => void;
  onEmail: (mode: "login" | "signup", email: string, password: string) => Promise<void>;
  onGoogle: (credential: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<"login" | "signup">("signup");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const googleSlot = useRef<HTMLDivElement>(null);
  const googleClientId = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;

  // Render the official Google button when a client id is configured and the
  // GIS script is available; otherwise the email path still works fully.
  useEffect(() => {
    if (!googleClientId || !googleSlot.current) return;
    let cancelled = false;
    const tryRender = () => {
      if (cancelled) return;
      if (window.google?.accounts?.id) {
        window.google.accounts.id.initialize({
          client_id: googleClientId,
          callback: response => {
            setBusy(true);
            setError(null);
            onGoogle(response.credential)
              .catch(err => setError(err instanceof Error ? err.message : "Google sign-in failed."))
              .finally(() => setBusy(false));
          },
        });
        window.google.accounts.id.renderButton(googleSlot.current!, { theme: "outline", size: "large", shape: "pill", width: 300 });
        return;
      }
      setTimeout(tryRender, 300);
    };
    if (!document.getElementById("gis-script")) {
      const script = document.createElement("script");
      script.id = "gis-script";
      script.src = "https://accounts.google.com/gsi/client";
      script.async = true;
      document.head.appendChild(script);
    }
    tryRender();
    return () => {
      cancelled = true;
    };
  }, [googleClientId, onGoogle]);

  const submit = () => {
    setBusy(true);
    setError(null);
    onEmail(mode, email.trim(), password)
      .catch(err => setError(err instanceof Error ? err.message : "Something went wrong."))
      .finally(() => setBusy(false));
  };

  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-[#211848]/25 p-4 backdrop-blur-sm" onClick={onClose}>
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.96 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.4, ease: [0.22, 0.8, 0.2, 1] }}
        className="glass-panel w-full max-w-md rounded-[30px] p-7"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-center justify-center gap-1.5 text-xs font-bold tracking-wide text-[#5B3DE0] dark:text-[#a794ff]">
          <Cloud className="size-4" />MAKE IT PERMANENT
        </div>
        <h2 className="mt-2 text-center text-2xl font-bold tracking-[-.03em] text-[#1A1E28] dark:text-[#f2f4f8]">
          {mode === "signup" ? "Keep your world" : "Welcome back"}
        </h2>
        <p className="mt-2 text-center text-sm leading-6 text-[#645980] dark:text-[#b3abcf]">
          {identity ? `Save ${identity.username}'s name, hub, devices and history across visits.` : "Save your name, hub, devices and history across visits."}{" "}
          Totally optional — anonymous mode keeps working without it.
        </p>

        {googleClientId ? (
          <div className="mt-5 flex justify-center"><div ref={googleSlot} /></div>
        ) : (
          <p className="mt-5 rounded-[14px] bg-white/55 dark:bg-[#1a1e28]/55 px-3 py-2 text-center text-xs text-[#645980] dark:text-[#b3abcf]">
            Google sign-in isn&apos;t configured on this server yet — email works below.
          </p>
        )}

        <div className="mt-4 flex items-center gap-3">
          <span className="h-px flex-1 bg-[#DCD6FF] dark:bg-[#37325a]" />
          <span className="text-[11px] font-semibold text-[#8B80AE] dark:text-[#8b83ab]">OR WITH EMAIL</span>
          <span className="h-px flex-1 bg-[#DCD6FF] dark:bg-[#37325a]" />
        </div>

        <label className="mt-4 block text-left">
          <span className="mb-1.5 block text-xs font-semibold text-[#30255D] dark:text-[#e8e3ff]">Email</span>
          <input
            type="email"
            autoComplete="email"
            value={email}
            onChange={event => setEmail(event.target.value)}
            placeholder="you@example.com"
            className="focus-ring h-12 w-full rounded-[14px] border border-[#DCD6FF] dark:border-[#37325a] bg-white/75 dark:bg-[#1a1e28]/75 px-4 text-sm font-semibold text-[#30255D] dark:text-[#e8e3ff] outline-none placeholder:font-normal placeholder:text-[#A7A0C6] dark:placeholder:text-[#8b83ab]"
          />
        </label>
        <label className="mt-3 block text-left">
          <span className="mb-1.5 block text-xs font-semibold text-[#30255D] dark:text-[#e8e3ff]">Password</span>
          <div className="relative">
            <input
              type={showPassword ? "text" : "password"}
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              value={password}
              onChange={event => setPassword(event.target.value)}
              onKeyDown={event => { if (event.key === "Enter" && !busy) submit(); }}
              placeholder="8+ characters"
              className="focus-ring h-12 w-full rounded-[14px] border border-[#DCD6FF] dark:border-[#37325a] bg-white/75 dark:bg-[#1a1e28]/75 px-4 pr-11 text-sm font-semibold text-[#30255D] dark:text-[#e8e3ff] outline-none placeholder:font-normal placeholder:text-[#A7A0C6] dark:placeholder:text-[#8b83ab]"
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-[#A7A0C6] dark:text-[#8b83ab] hover:text-[#625884] dark:hover:text-[#b3abcf]"
              aria-label={showPassword ? "Hide password" : "Show password"}
            >
              {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
            </button>
          </div>
        </label>

        {error && <p className="mt-3 text-center text-xs font-semibold text-[#B4457E] dark:text-[#d98cbe]">{error}</p>}

        <WorldButton className="mt-5 w-full" disabled={busy} onClick={submit}>
          {mode === "signup" ? <UserPlus className="size-4" /> : <LogIn className="size-4" />}
          {busy ? "One moment…" : mode === "signup" ? "Create account" : "Log in"}
        </WorldButton>

        <button
          type="button"
          onClick={() => { setMode(current => (current === "signup" ? "login" : "signup")); setError(null); }}
          className="focus-ring mt-3 w-full text-xs font-medium text-[#625884] dark:text-[#b3abcf] hover:text-[#5B3DE0] dark:hover:text-[#a794ff]"
        >
          {mode === "signup" ? "Already have an account? Log in" : "New here? Create an account"}
        </button>
        <button type="button" onClick={onClose} className="focus-ring mt-2 flex w-full items-center justify-center gap-1 text-xs font-medium text-[#625884] dark:text-[#b3abcf] hover:text-[#5B3DE0] dark:hover:text-[#a794ff]">
          <Mail className="size-3.5" />Keep using anonymous mode
        </button>
      </motion.div>
    </div>
  );
}
