"use client";

import { useEffect, useRef, useState } from "react";
import type { WorldPoint } from "@/lib/world";

export type WorldHub = { id: string; x: number; y: number; name: string; avatar: string; group?: string | null };

/** Client copy of the server's opaque hub-group token (same hash, same output)
 * so a session can match its own hub code against peers' group tokens. */
export function groupToken(code: string | null | undefined): string | null {
  if (!code) return null;
  const s = "g:" + String(code).toUpperCase();
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return "g" + h.toString(36);
}

/**
 * Live world presence over the existing /ws server. Every visitor opens one
 * lightweight watcher socket; sessions with a hub announce it (position, name,
 * avatar — nothing else). The server holds this roster in memory only, so a
 * hub vanishes from everyone's world the instant its tab closes or refreshes.
 */
export function useWorldPresence(ownHub: { position: WorldPoint; name: string; avatar: string; hubCode?: string | null } | null) {
  const [hubs, setHubs] = useState<WorldHub[]>([]);
  const [selfId, setSelfId] = useState<string | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const ownHubRef = useRef(ownHub);
  ownHubRef.current = ownHub;

  // One watcher socket for the lifetime of the page, with simple reconnect.
  useEffect(() => {
    let disposed = false;
    let retry: ReturnType<typeof setTimeout> | null = null;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const socket = new WebSocket(`${protocol}//${window.location.host}/ws`);
      socketRef.current = socket;
      socket.onopen = () => {
        socket.send(JSON.stringify({ type: "world-watch" }));
        const hub = ownHubRef.current;
        if (hub) {
          socket.send(JSON.stringify({ type: "world-announce", hub: { x: hub.position.x, y: hub.position.y, name: hub.name, avatar: hub.avatar, hubCode: hub.hubCode ?? null } }));
        }
      };
      socket.onmessage = event => {
        try {
          const message = JSON.parse(event.data as string);
          if (message.type === "world-hubs" && Array.isArray(message.hubs)) setHubs(message.hubs);
          else if (message.type === "world-welcome") setSelfId(message.id ?? null);
        } catch {
          // binary/other frames — not for us
        }
      };
      socket.onclose = () => {
        socketRef.current = null;
        setHubs([]);
        if (!disposed) retry = setTimeout(connect, 2000);
      };
    };

    connect();
    return () => {
      disposed = true;
      if (retry) clearTimeout(retry);
      socketRef.current?.close();
    };
  }, []);

  // Announce or retract whenever our own hub changes. Position updates are
  // throttled (~12/s, trailing edge) so live drags stream smoothly without
  // flooding the socket, and the final drop position always lands exactly.
  const throttleRef = useRef<{ timer: ReturnType<typeof setTimeout> | null; lastSent: number }>({ timer: null, lastSent: 0 });
  useEffect(() => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return;
    if (!ownHub) {
      if (throttleRef.current.timer) clearTimeout(throttleRef.current.timer);
      throttleRef.current.timer = null;
      socket.send(JSON.stringify({ type: "world-retract" }));
      return;
    }
    const send = () => {
      const hub = ownHubRef.current;
      const live = socketRef.current;
      if (!hub || !live || live.readyState !== WebSocket.OPEN) return;
      throttleRef.current.lastSent = Date.now();
      live.send(JSON.stringify({ type: "world-announce", hub: { x: hub.position.x, y: hub.position.y, name: hub.name, avatar: hub.avatar, hubCode: hub.hubCode ?? null } }));
    };
    const elapsed = Date.now() - throttleRef.current.lastSent;
    if (throttleRef.current.timer) clearTimeout(throttleRef.current.timer);
    throttleRef.current.timer = setTimeout(send, Math.max(0, 80 - elapsed));
  }, [ownHub]);

  // Everyone else's hubs (our own renders via the richer ownHub component).
  const peerHubs = hubs.filter(hub => hub.id !== selfId);
  return { peerHubs };
}
