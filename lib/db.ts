import { Pool } from "pg";
import fs from "node:fs";
import path from "node:path";

declare global {
  // eslint-disable-next-line no-var
  var __ctrlpastePool: Pool | undefined;
}

/** Lazily-created singleton pool so hot-reload in dev doesn't leak connections. */
export function getPool(): Pool {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set. Add it to .env.local (see .env.example).");
  }
  if (!global.__ctrlpastePool) {
    global.__ctrlpastePool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
      max: 5,
      // Don't let a slow/hung query pin a connection or a request forever.
      statement_timeout: 10_000,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
    });
    // A pool 'error' on an idle client (e.g. Neon closing a cold connection)
    // is emitted on the pool itself; without a listener it crashes the process.
    global.__ctrlpastePool.on("error", err => console.error("pg pool error:", err.message));
  }
  return global.__ctrlpastePool;
}

let bootstrapped = false;

/** Ensures the schema exists. Safe to call repeatedly (idempotent DDL). */
export async function ensureSchema(): Promise<void> {
  if (bootstrapped) return;
  const pool = getPool();
  const schemaPath = path.join(process.cwd(), "db", "schema.sql");
  const sql = fs.readFileSync(schemaPath, "utf8");
  await pool.query(sql);
  bootstrapped = true;
}

export const HUB_TTL_MS = 60 * 60 * 1000; // 60 minutes, extended on activity.

export type HubRow = { id: string; code: string; created_at: string; expires_at: string; status: string };
export type DeviceRow = { id: string; hub_id: string; label: string; role: "host" | "guest"; connected: boolean; joined_at: string; last_seen_at: string };
export type TransferRow = {
  id: string;
  hub_id: string;
  sender_device_id: string | null;
  kind: string;
  file_name: string | null;
  mime_type: string | null;
  byte_size: string | null;
  thumbnail_data: string | null;
  status: string;
  created_at: string;
  delivered_at: string | null;
};

export async function createHub(id: string, code: string): Promise<HubRow> {
  await ensureSchema();
  const pool = getPool();
  const expiresAt = new Date(Date.now() + HUB_TTL_MS);
  const result = await pool.query<HubRow>(
    `insert into hubs (id, code, expires_at) values ($1, $2, $3) returning *`,
    [id, code, expiresAt],
  );
  return result.rows[0];
}

export async function getHubByCode(code: string): Promise<HubRow | null> {
  await ensureSchema();
  const pool = getPool();
  const result = await pool.query<HubRow>(
    `select * from hubs where code = $1 and status = 'active' and expires_at > now()`,
    [code],
  );
  return result.rows[0] ?? null;
}

export async function extendHubExpiry(hubId: string): Promise<void> {
  const pool = getPool();
  await pool.query(`update hubs set expires_at = now() + interval '60 minutes' where id = $1`, [hubId]);
}

export async function listDevices(hubId: string): Promise<DeviceRow[]> {
  const pool = getPool();
  const result = await pool.query<DeviceRow>(`select * from devices where hub_id = $1 order by joined_at asc`, [hubId]);
  return result.rows;
}

export async function upsertDevice(id: string, hubId: string, label: string, role: "host" | "guest"): Promise<DeviceRow> {
  const pool = getPool();
  const result = await pool.query<DeviceRow>(
    `insert into devices (id, hub_id, label, role, connected, last_seen_at)
     values ($1, $2, $3, $4, true, now())
     on conflict (id) do update set connected = true, last_seen_at = now(), label = excluded.label
     returning *`,
    [id, hubId, label, role],
  );
  return result.rows[0];
}

export async function markDeviceConnection(deviceId: string, connected: boolean): Promise<void> {
  const pool = getPool();
  await pool.query(`update devices set connected = $2, last_seen_at = now() where id = $1`, [deviceId, connected]);
}

export async function insertTransfer(row: {
  id: string;
  hubId: string;
  senderDeviceId: string;
  kind: string;
  fileName: string | null;
  mimeType: string | null;
  byteSize: number | null;
  thumbnailData: string | null;
  status?: string;
}): Promise<TransferRow> {
  const pool = getPool();
  const result = await pool.query<TransferRow>(
    `insert into transfers (id, hub_id, sender_device_id, kind, file_name, mime_type, byte_size, thumbnail_data, status)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *`,
    [row.id, row.hubId, row.senderDeviceId, row.kind, row.fileName, row.mimeType, row.byteSize, row.thumbnailData, row.status ?? "uploading"],
  );
  return result.rows[0];
}

export async function markTransferDelivered(transferId: string): Promise<void> {
  const pool = getPool();
  await pool.query(`update transfers set status = 'delivered', delivered_at = now() where id = $1`, [transferId]);
}

export async function markTransferFailed(transferId: string): Promise<void> {
  const pool = getPool();
  await pool.query(`update transfers set status = 'failed' where id = $1`, [transferId]);
}

export async function deleteTransfer(transferId: string): Promise<void> {
  const pool = getPool();
  await pool.query(`delete from transfers where id = $1`, [transferId]);
}

export async function listTransfers(hubId: string): Promise<TransferRow[]> {
  const pool = getPool();
  const result = await pool.query<TransferRow>(`select * from transfers where hub_id = $1 order by created_at asc`, [hubId]);
  return result.rows;
}

/** Deletes hubs (and cascading devices/transfers) past their expiry. Returns codes removed. */
export async function sweepExpiredHubs(): Promise<string[]> {
  const pool = getPool();
  const result = await pool.query<{ code: string }>(`delete from hubs where expires_at < now() returning code`);
  return result.rows.map(row => row.code);
}

// ---- Permanent accounts (opt-in). Anonymous mode never calls any of these. ----

export type UserRow = {
  id: string;
  email: string;
  google_sub: string | null;
  password_hash: string | null;
  username: string | null;
  avatar: string | null;
  hub_x: number | null;
  hub_y: number | null;
  created_at: string;
};

export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

export async function findUserByEmail(email: string): Promise<UserRow | null> {
  await ensureSchema();
  const result = await getPool().query<UserRow>(`select * from users where lower(email) = lower($1)`, [email]);
  return result.rows[0] ?? null;
}

export async function findUserByGoogleSub(sub: string): Promise<UserRow | null> {
  await ensureSchema();
  const result = await getPool().query<UserRow>(`select * from users where google_sub = $1`, [sub]);
  return result.rows[0] ?? null;
}

export async function createUser(row: { id: string; email: string; googleSub?: string | null; passwordHash?: string | null; username?: string | null; avatar?: string | null }): Promise<UserRow> {
  await ensureSchema();
  const result = await getPool().query<UserRow>(
    `insert into users (id, email, google_sub, password_hash, username, avatar) values ($1, $2, $3, $4, $5, $6) returning *`,
    [row.id, row.email, row.googleSub ?? null, row.passwordHash ?? null, row.username ?? null, row.avatar ?? null],
  );
  return result.rows[0];
}

export async function updateUserProfile(userId: string, patch: { username?: string; avatar?: string; hubX?: number; hubY?: number }): Promise<UserRow> {
  await ensureSchema();
  const result = await getPool().query<UserRow>(
    `update users set
       username = coalesce($2, username),
       avatar = coalesce($3, avatar),
       hub_x = coalesce($4, hub_x),
       hub_y = coalesce($5, hub_y)
     where id = $1 returning *`,
    [userId, patch.username ?? null, patch.avatar ?? null, patch.hubX ?? null, patch.hubY ?? null],
  );
  return result.rows[0];
}

export async function createSession(token: string, userId: string): Promise<void> {
  await ensureSchema();
  await getPool().query(`insert into user_sessions (token, user_id, expires_at) values ($1, $2, $3)`, [token, userId, new Date(Date.now() + SESSION_TTL_MS)]);
}

export async function findSessionUser(token: string): Promise<UserRow | null> {
  await ensureSchema();
  const result = await getPool().query<UserRow>(
    `select u.* from user_sessions s join users u on u.id = s.user_id where s.token = $1 and s.expires_at > now()`,
    [token],
  );
  return result.rows[0] ?? null;
}

export async function deleteSession(token: string): Promise<void> {
  await ensureSchema();
  await getPool().query(`delete from user_sessions where token = $1`, [token]);
}

export async function touchUserDevice(userId: string, label: string): Promise<void> {
  await ensureSchema();
  await getPool().query(
    `insert into user_devices (id, user_id, label) values (gen_random_uuid(), $1, $2)
     on conflict (user_id, label) do update set last_seen_at = now()`,
    [userId, label],
  );
}

export async function listUserDevices(userId: string): Promise<{ id: string; label: string; first_seen_at: string; last_seen_at: string }[]> {
  await ensureSchema();
  const result = await getPool().query(`select id, label, first_seen_at, last_seen_at from user_devices where user_id = $1 order by last_seen_at desc`, [userId]);
  return result.rows;
}

export async function recordUserTransfer(row: { id: string; userId: string; kind: string; fileName: string | null; mimeType: string | null; byteSize: number | null; direction: string }): Promise<void> {
  await ensureSchema();
  await getPool().query(
    `insert into user_transfers (id, user_id, kind, file_name, mime_type, byte_size, direction) values ($1, $2, $3, $4, $5, $6, $7) on conflict (id) do nothing`,
    [row.id, row.userId, row.kind, row.fileName, row.mimeType, row.byteSize, row.direction],
  );
}

export async function listUserTransfers(userId: string, limit = 50): Promise<Record<string, unknown>[]> {
  await ensureSchema();
  const result = await getPool().query(`select * from user_transfers where user_id = $1 order by created_at desc limit $2`, [userId, limit]);
  return result.rows;
}
