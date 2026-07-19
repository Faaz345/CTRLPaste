"use client";

import { useCallback, useEffect, useState } from "react";

export type Identity = { username: string; avatar: string };

const LEGACY_STORAGE_KEY = "ctrlpaste:identity";

/** Playful cartoon avatars — emoji keep this dependency-free and instantly recognizable. */
export const AVATARS = ["🦊", "🐼", "🐸", "🐙", "🦄", "🐝", "🦖", "🐧", "🦋", "🐬", "🦉", "🐨"];

/**
 * Anonymous identity: in-memory ONLY. A refresh clears the username along with
 * the hub and history — that's the contract of anonymous mode. Permanent
 * identity comes from the opt-in account layer (lib/use-account.ts), which
 * re-hydrates this state after sign-in.
 */
export function useIdentity() {
  const [identity, setIdentityState] = useState<Identity | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    // Clear anything an earlier build persisted so old visitors get true anonymity too.
    try {
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // storage unavailable — nothing to clean
    }
    setReady(true);
  }, []);

  const save = useCallback((next: Identity) => {
    setIdentityState(next);
  }, []);

  const reset = useCallback(() => {
    setIdentityState(null);
  }, []);

  return { identity, ready, save, reset };
}

/** Stable per-session id. Random so two windows never collide on their own key. */
function makeSessionId() {
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/**
 * Live username presence backed by the server registry (in-memory, no accounts).
 * Works across ANY browser or device: a name held by another live session is
 * reported as taken. BroadcastChannel is layered on for instant same-browser
 * feedback, but the server check is the source of truth.
 *
 * Pass the name this session currently owns (or "" while onboarding) so it is
 * claimed/heart-beaten and excluded from the "taken" result.
 */
export function useNameRegistry(myName: string) {
  const [sessionId] = useState(makeSessionId);
  const [remoteTaken, setRemoteTaken] = useState<Set<string>>(new Set());
  const [localTaken, setLocalTaken] = useState<Set<string>>(new Set());
  // The name currently being typed — checked live against the server.
  const [probe, setProbe] = useState("");

  // Claim + heartbeat the name this session owns so peers see it as taken.
  useEffect(() => {
    if (typeof window === "undefined") return;
    let stop = false;
    const post = (action: string) =>
      fetch("/api/names", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, name: myName, sessionId }),
      }).catch(() => {});

    if (myName.trim()) {
      post("claim");
      const beat = setInterval(() => !stop && post("heartbeat"), 15_000);
      return () => {
        stop = true;
        clearInterval(beat);
        post("release");
      };
    }
  }, [myName, sessionId]);

  // Same-browser instant channel (bonus on top of the server check).
  useEffect(() => {
    if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel("ctrlpaste:presence");
    const peers = new Map<string, string>();
    const publish = () => setLocalTaken(new Set([...peers.values()].map(n => n.trim().toLowerCase()).filter(Boolean)));
    const announce = () => channel.postMessage({ kind: "claim", id: sessionId, name: myName });
    channel.onmessage = event => {
      const msg = event.data as { kind: string; id: string; name?: string };
      if (!msg || msg.id === sessionId) return;
      if (msg.kind === "hello") announce();
      else if (msg.kind === "claim") { peers.set(msg.id, msg.name ?? ""); publish(); }
      else if (msg.kind === "bye") { peers.delete(msg.id); publish(); }
    };
    channel.postMessage({ kind: "hello", id: sessionId });
    announce();
    const bye = () => channel.postMessage({ kind: "bye", id: sessionId });
    window.addEventListener("pagehide", bye);
    return () => { bye(); window.removeEventListener("pagehide", bye); channel.close(); };
  }, [myName, sessionId]);

  // Live server availability check for the name being typed (debounced).
  useEffect(() => {
    const candidate = probe.trim();
    if (!candidate) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      fetch("/api/names", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "check", name: candidate, sessionId }),
      })
        .then(res => res.json())
        .then(data => {
          if (cancelled) return;
          setRemoteTaken(prev => {
            const next = new Set(prev);
            if (data?.available === false) next.add(candidate.toLowerCase());
            else next.delete(candidate.toLowerCase());
            return next;
          });
        })
        .catch(() => {});
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [probe, sessionId]);

  const isTaken = useCallback(
    (candidate: string) => {
      const k = candidate.trim().toLowerCase();
      return !!k && (localTaken.has(k) || remoteTaken.has(k));
    },
    [localTaken, remoteTaken],
  );

  // Call this as the user types so the server can be consulted for that name.
  const checkName = useCallback((candidate: string) => setProbe(candidate), []);

  return { isTaken, checkName };
}
