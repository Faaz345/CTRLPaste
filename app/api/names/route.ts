import { NextResponse } from "next/server";
import { clientIp, rateLimit, tooMany } from "@/lib/http";

/**
 * Live username registry — presence only, NOT accounts.
 *
 * Names live in memory and expire the moment a session stops heart-beating, so
 * nothing is stored, owned, or persisted. This is what lets onboarding veto a
 * name another live session (any browser or device) currently holds, without a
 * database table or authentication.
 *
 * Stored on globalThis so the map survives Next's dev hot-reload of this module.
 */
type Claim = { sessionId: string; expiresAt: number };
const store: Map<string, Claim> =
  (globalThis as { __ctrlpasteNames?: Map<string, Claim> }).__ctrlpasteNames ??
  ((globalThis as { __ctrlpasteNames?: Map<string, Claim> }).__ctrlpasteNames = new Map());

const TTL_MS = 30_000;
const key = (name: string) => name.trim().toLowerCase();

function sweep() {
  const now = Date.now();
  for (const [name, claim] of store) if (claim.expiresAt <= now) store.delete(name);
}

/** Is this name held by a *different* live session right now? */
function takenByOther(name: string, sessionId: string) {
  const claim = store.get(key(name));
  return !!claim && claim.expiresAt > Date.now() && claim.sessionId !== sessionId;
}

export async function POST(request: Request) {
  // Heartbeats fire every few seconds per live session, so allow a high
  // ceiling — this only exists to stop a single IP from flooding the registry.
  if (!rateLimit(`names:${clientIp(request)}`, 120, 60_000)) return tooMany();
  let body: { action?: string; name?: string; sessionId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid body." }, { status: 400 });
  }
  sweep();

  const name = typeof body.name === "string" ? body.name.slice(0, 24) : "";
  const sessionId = typeof body.sessionId === "string" ? body.sessionId.slice(0, 64) : "";

  if (body.action === "check") {
    return NextResponse.json({ available: !name.trim() || !takenByOther(name, sessionId) });
  }

  if (body.action === "claim") {
    if (!name.trim() || !sessionId) return NextResponse.json({ error: "Missing name or sessionId." }, { status: 400 });
    if (takenByOther(name, sessionId)) return NextResponse.json({ ok: false, taken: true });
    // Drop any other name this session previously held, then claim the new one.
    for (const [k, claim] of store) if (claim.sessionId === sessionId && k !== key(name)) store.delete(k);
    store.set(key(name), { sessionId, expiresAt: Date.now() + TTL_MS });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "heartbeat") {
    const claim = store.get(key(name));
    if (claim && claim.sessionId === sessionId) claim.expiresAt = Date.now() + TTL_MS;
    return NextResponse.json({ ok: true });
  }

  if (body.action === "release") {
    const claim = store.get(key(name));
    if (claim && claim.sessionId === sessionId) store.delete(key(name));
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "Unknown action." }, { status: 400 });
}
