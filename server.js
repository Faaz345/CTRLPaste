const { createServer } = require("node:http");
const { parse } = require("node:url");
const fs = require("node:fs");
const path = require("node:path");
const next = require("next");
const { WebSocketServer } = require("ws");
const { Pool } = require("pg");

const dev = process.env.NODE_ENV !== "production";
const hostname = process.env.HOST || "localhost";
const port = Number(process.env.PORT) || 3000;

try {
  // Reuse Next's own .env.local / .env loader so DATABASE_URL is available here too.
  // eslint-disable-next-line global-require
  require("next/dist/lib/load-env-config").loadEnvConfig(process.cwd(), dev);
} catch {
  // Fall back silently; DATABASE_URL may already be set in the environment.
}

const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();

const HEARTBEAT_INTERVAL_MS = 20_000;
const SWEEP_INTERVAL_MS = 60_000;

// Cross-Site WebSocket Hijacking guard: browsers always send Origin on a WS
// upgrade, so a cross-origin page trying to open our socket is rejected. Same-
// origin (Origin host === Host) is always allowed; extra hosts (custom domain,
// staging) can be listed in ALLOWED_ORIGINS. A missing Origin (non-browser
// client) is allowed — the attack vector is specifically a foreign web page.
const ALLOWED_ORIGINS = new Set(
  (process.env.ALLOWED_ORIGINS || "").split(",").map(s => s.trim()).filter(Boolean),
);
function isAllowedOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) return true;
  let originHost;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const host = request.headers["x-forwarded-host"] || request.headers.host;
  if (host && originHost === host) return true;
  return ALLOWED_ORIGINS.has(origin) || ALLOWED_ORIGINS.has(originHost);
}

// Per-IP live socket cap. Stops one client (or a script) from exhausting the
// process with thousands of sockets and unbounded world/hub Map growth. A real
// user has a handful: phone + desktop + a few tabs.
const MAX_SOCKETS_PER_IP = 40;
const socketsPerIp = new Map();
function ipOf(request) {
  const forwarded = request.headers["x-forwarded-for"];
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.socket.remoteAddress || "unknown";
}

let pool = null;
function getPool() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set. Add it to .env.local (see .env.example).");
  }
  if (!pool) {
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      ssl: { rejectUnauthorized: false },
      max: 5,
      statement_timeout: 10_000,
      connectionTimeoutMillis: 10_000,
      idleTimeoutMillis: 30_000,
    });
    // Without an 'error' listener a dropped idle Neon connection crashes the
    // whole process; log and let the pool re-establish on the next query.
    pool.on("error", error => console.error("pg pool error:", error.message));
  }
  return pool;
}

let schemaReady = null;
function ensureSchema() {
  if (!schemaReady) {
    const sql = fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");
    // Don't cache a rejected promise — a failed first attempt (e.g. Neon cold
    // start) would otherwise poison every later call. Reset so the next query
    // path can retry the bootstrap.
    schemaReady = getPool()
      .query(sql)
      .catch(error => {
        schemaReady = null;
        throw error;
      });
  }
  return schemaReady;
}

async function getHubByCode(code) {
  const result = await getPool().query(
    `select * from hubs where code = $1 and status = 'active' and expires_at > now()`,
    [code],
  );
  return result.rows[0] ?? null;
}

async function extendHubExpiry(hubId) {
  await getPool().query(`update hubs set expires_at = now() + interval '60 minutes' where id = $1`, [hubId]);
}

async function listDevices(hubId) {
  const result = await getPool().query(`select * from devices where hub_id = $1 order by joined_at asc`, [hubId]);
  return result.rows;
}

async function upsertDevice(id, hubId, label, role) {
  const result = await getPool().query(
    `insert into devices (id, hub_id, label, role, connected, last_seen_at)
     values ($1, $2, $3, $4, true, now())
     on conflict (id) do update set connected = true, last_seen_at = now(), label = excluded.label
     returning *`,
    [id, hubId, label, role],
  );
  return result.rows[0];
}

async function markDeviceConnection(deviceId, connected) {
  await getPool().query(`update devices set connected = $2, last_seen_at = now() where id = $1`, [deviceId, connected]);
}

async function insertTransfer(row) {
  const result = await getPool().query(
    `insert into transfers (id, hub_id, sender_device_id, kind, file_name, mime_type, byte_size, thumbnail_data, status)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9) returning *`,
    [row.id, row.hubId, row.senderDeviceId, row.kind, row.fileName, row.mimeType, row.byteSize, row.thumbnailData, row.status || "uploading"],
  );
  return result.rows[0];
}

async function markTransferDelivered(transferId) {
  await getPool().query(`update transfers set status = 'delivered', delivered_at = now() where id = $1`, [transferId]);
}

async function markTransferFailed(transferId) {
  await getPool().query(`update transfers set status = 'failed' where id = $1`, [transferId]);
}

async function deleteTransferRow(transferId) {
  await getPool().query(`delete from transfers where id = $1`, [transferId]);
}

async function listTransfers(hubId) {
  const result = await getPool().query(`select * from transfers where hub_id = $1 order by created_at asc`, [hubId]);
  return result.rows;
}

async function sweepExpiredHubs() {
  const result = await getPool().query(`delete from hubs where expires_at < now() returning id, code`);
  return result.rows;
}

/** hubId -> Map<deviceId, { socket, label, role }> */
const hubConnections = new Map();

/**
 * Live world presence: socket -> { id, hub } where hub is null (watcher only)
 * or { x, y, name, avatar }. In-memory only — never persisted to Neon. A hub
 * exists in the world exactly as long as its session's socket is open.
 */
const worldClients = new Map();
let worldClientSeq = 0;

const WORLD_W = 4000;
const WORLD_H = 3000;

function worldRoster() {
  return Array.from(worldClients.values())
    .filter(client => client.hub)
    .map(client => ({ id: client.id, ...client.hub }));
}

function broadcastWorld() {
  const payload = JSON.stringify({ type: "world-hubs", hubs: worldRoster() });
  for (const socket of worldClients.keys()) {
    if (socket.readyState === socket.OPEN) socket.send(payload);
  }
}

/** Spiral-nudge a position so two sessions picking the same spot don't stack. */
function nudgeApart(hub, ownId) {
  const others = worldRoster().filter(entry => entry.id !== ownId);
  let { x, y } = hub;
  let step = 0;
  while (others.some(other => Math.hypot(other.x - x, other.y - y) < 160) && step < 40) {
    step += 1;
    x = hub.x + Math.cos(step * 2.4) * 170 * Math.sqrt(step);
    y = hub.y + Math.sin(step * 2.4) * 110 * Math.sqrt(step);
  }
  x = Math.min(WORLD_W - 220, Math.max(220, x));
  y = Math.min(WORLD_H - 220, Math.max(220, y));
  return { ...hub, x, y };
}

function handleWorldWatch(socket) {
  if (!worldClients.has(socket)) worldClients.set(socket, { id: `w${++worldClientSeq}`, hub: null });
  sendJson(socket, { type: "world-welcome", id: worldClients.get(socket).id });
  sendJson(socket, { type: "world-hubs", hubs: worldRoster() });
}

/** Opaque token for a hub code so clients can see "same hub" without the
 * joinable code itself ever being broadcast to the whole world. */
function groupToken(code) {
  if (!code) return null;
  const s = "g:" + String(code).toUpperCase();
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return "g" + h.toString(36);
}

function handleWorldAnnounce(socket, message) {
  const client = worldClients.get(socket);
  const hub = message.hub;
  if (!client || !hub || typeof hub.x !== "number" || typeof hub.y !== "number") return;
  const clean = {
    x: Math.min(WORLD_W, Math.max(0, hub.x)),
    y: Math.min(WORLD_H, Math.max(0, hub.y)),
    name: String(hub.name || "Someone").slice(0, 24),
    avatar: String(hub.avatar || "🙂").slice(0, 8),
    group: groupToken(hub.hubCode),
  };
  // Nudge apart only on initial placement; live drags must track 1:1 or the
  // hub would fight the server while its owner moves it near a neighbour.
  client.hub = client.hub ? clean : nudgeApart(clean, client.id);
  broadcastWorld();
}

function handleWorldRetract(socket) {
  const client = worldClients.get(socket);
  if (client && client.hub) {
    client.hub = null;
    broadcastWorld();
  }
}

// Keep in sync with lib/transfer-protocol.ts's MAX_TRANSFER_BYTES. Every chunk
// is relayed through this server, so each transfer burns real egress bandwidth;
// the low beta cap bounds hosting cost, not memory (bytes are streamed, never
// buffered whole here).
const MAX_TRANSFER_BYTES = 2 * 1024 * 1024 * 1024;

function broadcastPresence(hubId) {
  const connections = hubConnections.get(hubId);
  if (!connections) return;
  const devices = Array.from(connections.entries()).map(([deviceId, info]) => ({
    id: deviceId,
    label: info.label,
    role: info.role,
    connected: true,
  }));
  const payload = JSON.stringify({ type: "presence", devices });
  for (const info of connections.values()) {
    if (info.socket.readyState === info.socket.OPEN) info.socket.send(payload);
  }
}

function sendJson(socket, message) {
  if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
}

function broadcastToHub(hubId, message, { excludeDeviceId } = {}) {
  const connections = hubConnections.get(hubId);
  if (!connections) return;
  const payload = JSON.stringify(message);
  for (const [deviceId, info] of connections.entries()) {
    if (excludeDeviceId && deviceId === excludeDeviceId) continue;
    if (info.socket.readyState === info.socket.OPEN) info.socket.send(payload);
  }
}

function broadcastBinaryToHub(hubId, buffer, { excludeDeviceId } = {}) {
  const connections = hubConnections.get(hubId);
  if (!connections) return;
  for (const [deviceId, info] of connections.entries()) {
    if (excludeDeviceId && deviceId === excludeDeviceId) continue;
    if (info.socket.readyState === info.socket.OPEN) info.socket.send(buffer, { binary: true });
  }
}

async function handleHello(socket, state, message) {
  const { hubCode, deviceId, deviceLabel, role } = message;
  if (!hubCode || !deviceId || !role) {
    sendJson(socket, { type: "error", message: "Missing hubCode, deviceId, or role." });
    return;
  }
  const hub = await getHubByCode(String(hubCode).toUpperCase());
  if (!hub) {
    sendJson(socket, { type: "hub-expired" });
    socket.close();
    return;
  }
  await upsertDevice(deviceId, hub.id, deviceLabel || "Unnamed device", role === "host" ? "host" : "guest");
  await extendHubExpiry(hub.id);

  state.hubId = hub.id;
  state.deviceId = deviceId;

  if (!hubConnections.has(hub.id)) hubConnections.set(hub.id, new Map());
  hubConnections.get(hub.id).set(deviceId, { socket, label: deviceLabel || "Unnamed device", role: role === "host" ? "host" : "guest" });

  const [devices, transfers] = await Promise.all([listDevices(hub.id), listTransfers(hub.id)]);
  sendJson(socket, {
    type: "welcome",
    deviceId,
    hub: { code: hub.code, expiresAt: hub.expires_at },
    devices: devices.map(device => ({ id: device.id, label: device.label, role: device.role, connected: hubConnections.get(hub.id).has(device.id) })),
    transfers: transfers.map(transfer => ({
      id: transfer.id,
      kind: transfer.kind,
      fileName: transfer.file_name,
      mimeType: transfer.mime_type,
      byteSize: transfer.byte_size ? Number(transfer.byte_size) : null,
      thumbnailDataUrl: transfer.thumbnail_data,
      status: transfer.status,
      fromDeviceId: transfer.sender_device_id,
    })),
  });
  broadcastPresence(hub.id);
}

async function handleTransferStart(socket, state, message) {
  if (!state.hubId || !state.deviceId) {
    sendJson(socket, { type: "error", message: "Join a hub before sending a transfer." });
    return;
  }
  const { transferId, kind, fileName, mimeType, byteSize } = message;
  if (typeof byteSize === "number" && byteSize > MAX_TRANSFER_BYTES) {
    sendJson(socket, { type: "transfer-failed", transferId, reason: `That file is larger than the ${Math.round(MAX_TRANSFER_BYTES / (1024 * 1024 * 1024))}GB limit.` });
    return;
  }

  // Broadcast BEFORE persisting. Chunk relays (binary frames) have zero DB
  // latency, so if we awaited the insert here first, chunks sent right after
  // this message (and even "transfer-complete") could race ahead and reach a
  // receiver before the record this message creates does -- leaving the
  // receiver's progress UI stuck with nothing to attach updates to. The
  // thumbnail (if any) follows separately via "transfer-thumbnail" once the
  // sender has generated it, so it never blocks this instant card.
  broadcastToHub(state.hubId, {
    type: "transfer-added",
    transfer: {
      id: transferId,
      kind: kind || "file",
      fileName: fileName || null,
      mimeType: mimeType || null,
      byteSize: typeof byteSize === "number" ? byteSize : null,
      thumbnailDataUrl: null,
    },
    fromDeviceId: state.deviceId,
  });

  const hubId = state.hubId;
  insertTransfer({
    id: transferId,
    hubId,
    senderDeviceId: state.deviceId,
    kind: kind || "file",
    fileName: fileName || null,
    mimeType: mimeType || null,
    byteSize: typeof byteSize === "number" ? byteSize : null,
    thumbnailData: null,
    status: "uploading",
  }).catch(error => {
    // eslint-disable-next-line no-console
    console.error("Failed to persist transfer metadata:", error.message);
  });
  extendHubExpiry(hubId).catch(() => {});
}

/**
 * Relays a raw binary chunk frame (see lib/transfer-protocol.ts for the wire
 * format) to every other device in the hub, verbatim and unparsed. The
 * server never buffers, decodes, or persists file bytes -- it is a pure
 * passthrough, which is what keeps memory use flat regardless of file size.
 */
function handleBinaryChunk(socket, state, buffer) {
  if (!state.hubId || !state.deviceId) return;
  broadcastBinaryToHub(state.hubId, buffer, { excludeDeviceId: state.deviceId });
}

function handleTransferComplete(socket, state, message) {
  if (!state.hubId || !state.deviceId) return;
  const { transferId, checksum, byteSize } = message;
  broadcastToHub(state.hubId, { type: "transfer-complete", transferId, checksum: checksum || null, byteSize: typeof byteSize === "number" ? byteSize : null, fromDeviceId: state.deviceId });
  markTransferDelivered(transferId).catch(error => {
    // eslint-disable-next-line no-console
    console.error("Failed to mark transfer delivered:", error.message);
  });
  extendHubExpiry(state.hubId).catch(() => {});
}

/** Lightweight control messages relayed as-is to the rest of the hub (thumbnail
 * follow-ups, chunk acks for resume tracking, and pause/resume notices). None
 * of these carry file bytes, so no size limits or DB writes are involved. */
function handleRelayedControl(socket, state, message) {
  if (!state.hubId || !state.deviceId) return;
  broadcastToHub(state.hubId, { ...message, fromDeviceId: state.deviceId }, { excludeDeviceId: state.deviceId });
}

async function handleTransferFailedReport(socket, state, message) {
  if (!state.hubId || !state.deviceId) return;
  const { transferId, reason } = message;
  await markTransferFailed(transferId);
  broadcastToHub(state.hubId, { type: "transfer-failed", transferId, reason: reason || "Transfer failed." });
}

async function handleTransferDelete(socket, state, message) {
  if (!state.hubId || !state.deviceId) return;
  const { transferId } = message;
  await deleteTransferRow(transferId);
  broadcastToHub(state.hubId, { type: "transfer-removed", transferId });
}

async function handleClose(state) {
  if (!state.hubId || !state.deviceId) return;
  const connections = hubConnections.get(state.hubId);
  if (connections) {
    connections.delete(state.deviceId);
    if (connections.size === 0) hubConnections.delete(state.hubId);
  }
  try {
    await markDeviceConnection(state.deviceId, false);
  } catch {
    // Hub may already be gone; ignore.
  }
  broadcastPresence(state.hubId);
}

async function main() {
  await app.prepare();
  // Don't block startup on the database: the world/canvas still needs to work
  // even before DATABASE_URL is configured. Hub creation/join simply errors
  // gracefully until it's set.
  if (process.env.DATABASE_URL) {
    ensureSchema().catch(error => {
      // eslint-disable-next-line no-console
      console.error("Failed to initialize database schema:", error.message);
    });
  } else {
    // eslint-disable-next-line no-console
    console.warn("DATABASE_URL is not set \u2014 hub creation/joining will be unavailable until it's configured (see .env.example).");
  }

  const server = createServer((req, res) => {
    // Railway healthcheck: answer instantly without going through Next so the
    // container is reported healthy even while the DB is warming up.
    if (req.url === "/healthz") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end("ok");
      return;
    }
    const parsedUrl = parse(req.url, true);
    handle(req, res, parsedUrl);
  });

  // Payload cap covers one binary chunk frame (default 256KB payload + a small
  // JSON header) with generous headroom, plus any JSON control message.
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4 * 1024 * 1024 });

  server.on("upgrade", (request, socket, head) => {
    const { pathname } = parse(request.url);
    if (pathname !== "/ws") {
      socket.destroy();
      return;
    }
    // Reject cross-origin upgrades (CSWSH) before spending any resources.
    if (!isAllowedOrigin(request)) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
    // Cap concurrent sockets per IP to bound memory / connection abuse.
    const ip = ipOf(request);
    if ((socketsPerIp.get(ip) || 0) >= MAX_SOCKETS_PER_IP) {
      socket.write("HTTP/1.1 429 Too Many Requests\r\n\r\n");
      socket.destroy();
      return;
    }
    wss.handleUpgrade(request, socket, head, ws => {
      ws._ip = ip;
      socketsPerIp.set(ip, (socketsPerIp.get(ip) || 0) + 1);
      wss.emit("connection", ws, request);
    });
  });

  wss.on("connection", ws => {
    const state = { hubId: null, deviceId: null };
    let alive = true;
    // Without an 'error' listener, ws throws on a socket-level error
    // (ECONNRESET etc.) and can take the process down. Log and let 'close' run.
    ws.on("error", error => console.error("WebSocket error:", error.message));
    ws.on("pong", () => {
      alive = true;
    });
    const heartbeat = setInterval(() => {
      if (!alive) {
        ws.terminate();
        return;
      }
      alive = false;
      ws.ping();
    }, HEARTBEAT_INTERVAL_MS);

    ws.on("message", async (raw, isBinary) => {
      // File bytes arrive as binary frames (see lib/transfer-protocol.ts) and
      // are relayed verbatim -- never parsed as JSON, never buffered whole.
      if (isBinary) {
        handleBinaryChunk(ws, state, raw);
        return;
      }

      let message;
      try {
        message = JSON.parse(raw.toString());
      } catch {
        return;
      }
      try {
        if (message.type === "hello") await handleHello(ws, state, message);
        else if (message.type === "world-watch") handleWorldWatch(ws);
        else if (message.type === "world-announce") handleWorldAnnounce(ws, message);
        else if (message.type === "world-retract") handleWorldRetract(ws);
        else if (message.type === "transfer-start") await handleTransferStart(ws, state, message);
        else if (message.type === "transfer-complete") await handleTransferComplete(ws, state, message);
        else if (message.type === "transfer-failed") await handleTransferFailedReport(ws, state, message);
        else if (message.type === "transfer-delete") await handleTransferDelete(ws, state, message);
        else if (message.type === "transfer-thumbnail") handleRelayedControl(ws, state, message);
        else if (message.type === "transfer-ack") handleRelayedControl(ws, state, message);
        else if (message.type === "transfer-pause") handleRelayedControl(ws, state, message);
        else if (message.type === "transfer-resume") handleRelayedControl(ws, state, message);
        else if (message.type === "ping") sendJson(ws, { type: "pong" });
      } catch (error) {
        // Never leak internal error detail (SQL, stack) to the client.
        console.error("WebSocket message handler error:", error);
        sendJson(ws, { type: "error", message: "Something went wrong handling that request." });
      }
    });

    ws.on("close", () => {
      clearInterval(heartbeat);
      // Release this IP's socket slot.
      const ip = ws._ip;
      if (ip) {
        const remaining = (socketsPerIp.get(ip) || 1) - 1;
        if (remaining <= 0) socketsPerIp.delete(ip);
        else socketsPerIp.set(ip, remaining);
      }
      // Drop this session's world hub the instant its socket dies, so every
      // remaining client sees it disappear immediately.
      const worldClient = worldClients.get(ws);
      worldClients.delete(ws);
      if (worldClient?.hub) broadcastWorld();
      handleClose(state).catch(() => {});
    });
  });

  const sweepTimer = setInterval(() => {
    sweepExpiredHubs()
      .then(removed => {
        for (const hub of removed) {
          const connections = hubConnections.get(hub.id);
          if (!connections) continue;
          for (const info of connections.values()) {
            sendJson(info.socket, { type: "hub-expired" });
            info.socket.close();
          }
          hubConnections.delete(hub.id);
        }
      })
      .catch(() => {});
  }, SWEEP_INTERVAL_MS);

  server.listen(port, () => {
    // eslint-disable-next-line no-console
    console.log(`> CTRLPaste ready on http://${hostname}:${port} (WebSocket at /ws)`);
  });

  // Graceful shutdown: Railway sends SIGTERM on every redeploy. Close the
  // listener + sockets and drain the pool so in-flight relays finish and the
  // next boot isn't fighting half-open Neon connections. Force-exit after a
  // grace window so a stuck socket can't wedge the deploy.
  let shuttingDown = false;
  async function shutdown(signal) {
    if (shuttingDown) return;
    shuttingDown = true;
    // eslint-disable-next-line no-console
    console.log(`> ${signal} received — shutting down gracefully`);
    clearInterval(sweepTimer);
    const forceExit = setTimeout(() => process.exit(0), 10_000);
    forceExit.unref();
    for (const client of wss.clients) client.close(1001, "server shutting down");
    wss.close();
    server.close(() => {
      const done = () => process.exit(0);
      if (pool) pool.end().then(done, done);
      else done();
    });
  }
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

// Last-resort guards so a stray rejection/exception logs instead of silently
// killing the process (or, worse, leaving it half-dead). The relay is a pure
// passthrough, so there's nothing to roll back — just log and stay up.
process.on("unhandledRejection", reason => {
  // eslint-disable-next-line no-console
  console.error("Unhandled promise rejection:", reason);
});
process.on("uncaughtException", error => {
  // eslint-disable-next-line no-console
  console.error("Uncaught exception:", error);
});

main().catch(error => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
