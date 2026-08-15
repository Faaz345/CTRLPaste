import { NextRequest, NextResponse } from "next/server";
import { randomUUID, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import {
  createSession,
  createUser,
  deleteSession,
  findSessionUser,
  findUserByEmail,
  findUserByGoogleSub,
  getNeon,
  listUserDevices,
  listUserTransfers,
  touchUserDevice,
  updateUserProfile,
  recordUserTransfer,
  SESSION_TTL_MS,
  type UserRow,
} from "@/lib/db";
import { clientIp, fail, rateLimit, tooMany } from "@/lib/http";

/**
 * Opt-in permanent accounts. Anonymous mode never calls this route — the app
 * works fully without it. Session = httpOnly cookie -> user_sessions row.
 *
 * Google sign-in verifies a Google Identity Services ID token server-side via
 * Google's tokeninfo endpoint (no client secret needed for verification).
 * Email sign-in is scrypt-hashed password, stdlib only.
 */

const COOKIE = "ctrlpaste_session";

// Async scrypt: the sync variant blocks the single Node event loop for ~100ms
// per call, so a burst of logins would stall every other request (and every
// live WebSocket relay). This keeps the loop free.
const scryptAsync = promisify(scrypt);

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16).toString("hex");
  const hash = (await scryptAsync(password, salt, 64)) as Buffer;
  return `${salt}:${hash.toString("hex")}`;
}

async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = (await scryptAsync(password, salt, 64)) as Buffer;
  const expected = Buffer.from(hash, "hex");
  if (candidate.length !== expected.length) return false;
  return timingSafeEqual(candidate, expected);
}

function publicUser(user: UserRow) {
  return { id: user.id, email: user.email, username: user.username, avatar: user.avatar, hubX: user.hub_x, hubY: user.hub_y };
}

async function sessionUser(request: NextRequest): Promise<UserRow | null> {
  const token = request.cookies.get(COOKIE)?.value;
  if (!token) return null;
  return findSessionUser(token);
}

function withSessionCookie(response: NextResponse, token: string): NextResponse {
  response.cookies.set(COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_TTL_MS / 1000,
    path: "/",
  });
  return response;
}

async function verifyGoogleToken(credential: string): Promise<{ sub: string; email: string; name?: string } | null> {
  try {
    const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!response.ok) return null;
    const payload = (await response.json()) as { sub?: string; email?: string; name?: string; aud?: string; email_verified?: string };
    if (!payload.sub || !payload.email) return null;
    // When a client id is configured, enforce the token was issued for us.
    const expectedAud = process.env.GOOGLE_CLIENT_ID || process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID;
    if (expectedAud && payload.aud !== expectedAud) return null;
    if (payload.email_verified === "false") return null;
    return { sub: payload.sub, email: payload.email, name: payload.name };
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  try {
    const user = await sessionUser(request);
    if (!user) return NextResponse.json({ user: null });
    const scope = request.nextUrl.searchParams.get("include");
    const extra: Record<string, unknown> = {};
    if (scope?.includes("devices")) extra.devices = await listUserDevices(user.id);
    if (scope?.includes("history")) extra.history = await listUserTransfers(user.id);
    return NextResponse.json({ user: publicUser(user), ...extra });
  } catch (error) {
    return fail(error, "Account service unavailable.");
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const action = String(body.action ?? "");

    if (action === "signup" || action === "login") {
      // Throttle credential attempts per IP to blunt brute-force / enumeration
      // and to cap how many scrypt hashes we run concurrently.
      if (!rateLimit(`auth:${clientIp(request)}`, 10, 60_000)) return tooMany();
      const email = String(body.email ?? "").trim().toLowerCase();
      const password = String(body.password ?? "");
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
      if (password.length < 8) return NextResponse.json({ error: "Password must be at least 8 characters." }, { status: 400 });
      if (password.length > 200) return NextResponse.json({ error: "Password is too long." }, { status: 400 });

      let user = await findUserByEmail(email);
      if (action === "signup") {
        if (user) return NextResponse.json({ error: "An account with that email already exists — log in instead." }, { status: 409 });
        try {
          user = await createUser({
            id: randomUUID(),
            email,
            passwordHash: await hashPassword(password),
            username: typeof body.username === "string" ? body.username.slice(0, 24) : null,
            avatar: typeof body.avatar === "string" ? body.avatar.slice(0, 8) : null,
          });
        } catch (err) {
          // Catch username collision (23505 = unique_violation on users_username_lower_idx).
          if (err && typeof err === "object" && "code" in err && err.code === "23505") {
            return NextResponse.json({ error: "That username is already taken — pick a different one." }, { status: 409 });
          }
          throw err; // re-throw other errors to the outer catch
        }
      } else {
        if (!user || !user.password_hash || !(await verifyPassword(password, user.password_hash))) {
          return NextResponse.json({ error: "Email or password is incorrect." }, { status: 401 });
        }
      }
      const token = randomBytes(32).toString("hex");
      await createSession(token, user.id);
      return withSessionCookie(NextResponse.json({ user: publicUser(user) }), token);
    }

    if (action === "google") {
      if (!rateLimit(`auth:${clientIp(request)}`, 20, 60_000)) return tooMany();
      const credential = String(body.credential ?? "");
      const info = await verifyGoogleToken(credential);
      if (!info) return NextResponse.json({ error: "Google sign-in could not be verified." }, { status: 401 });
      let user = await findUserByGoogleSub(info.sub);
      if (!user) {
        user = await findUserByEmail(info.email);
        if (user) {
          // Same email signed up with password earlier — link the Google identity.
          await getNeon().query(`update users set google_sub = $2 where id = $1`, [user.id, info.sub]);
        } else {
          user = await createUser({
            id: randomUUID(),
            email: info.email,
            googleSub: info.sub,
            username: typeof body.username === "string" ? body.username.slice(0, 24) : (info.name ?? null),
            avatar: typeof body.avatar === "string" ? body.avatar.slice(0, 8) : null,
          });
        }
      }
      const token = randomBytes(32).toString("hex");
      await createSession(token, user.id);
      return withSessionCookie(NextResponse.json({ user: publicUser(user) }), token);
    }

    // Everything below requires a live session.
    const user = await sessionUser(request);
    if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

    if (action === "logout") {
      const token = request.cookies.get(COOKIE)?.value;
      if (token) await deleteSession(token);
      const response = NextResponse.json({ ok: true });
      response.cookies.delete(COOKIE);
      return response;
    }

    if (action === "profile") {
      const updated = await updateUserProfile(user.id, {
        username: typeof body.username === "string" ? body.username.slice(0, 24) : undefined,
        avatar: typeof body.avatar === "string" ? body.avatar.slice(0, 8) : undefined,
        hubX: typeof body.hubX === "number" ? body.hubX : undefined,
        hubY: typeof body.hubY === "number" ? body.hubY : undefined,
      });
      return NextResponse.json({ user: publicUser(updated) });
    }

    if (action === "device") {
      const label = String(body.label ?? "").slice(0, 64);
      if (label) await touchUserDevice(user.id, label);
      return NextResponse.json({ ok: true });
    }

    if (action === "record-transfer") {
      const id = String(body.id ?? "");
      if (id) {
        await recordUserTransfer({
          id,
          userId: user.id,
          kind: String(body.kind ?? "file"),
          fileName: typeof body.fileName === "string" ? body.fileName : null,
          mimeType: typeof body.mimeType === "string" ? body.mimeType : null,
          byteSize: typeof body.byteSize === "number" ? body.byteSize : null,
          direction: body.direction === "incoming" ? "incoming" : "outgoing",
        });
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (error) {
    return fail(error, "Account service unavailable.");
  }
}
