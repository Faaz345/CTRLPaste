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

let pool = null;
function getPool() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL is not set. Add it to .env.local (see .env.example).");
  }
  if (!pool) {
    pool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 5 });
  }
  return pool;
}

let schemaReady = null;
function ensureSchema() {
  if (!schemaReady) {
    const sql = fs.readFileSync(path.join(process.cwd(), "db", "schema.sql"), "utf8");
    schemaReady = getPool().query(sql);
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

// Keep in sync with lib/transfer-protocol.ts's MAX_TRANSFER_BYTES. Files are
// streamed chunk-by-chunk and never buffered whole in this relay, so this is
// only a sanity ceiling on the declared size, not a memory constraint.
const MAX_TRANSFER_BYTES = 20 * 1024 * 1024 * 1024;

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
    wss.handleUpgrade(request, socket, head, ws => wss.emit("connection", ws, request));
  });

  wss.on("connection", ws => {
    const state = { hubId: null, deviceId: null };
    let alive = true;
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
        sendJson(ws, { type: "error", message: error instanceof Error ? error.message : "Unexpected server error." });
      }
    });

    ws.on("close", () => {
      clearInterval(heartbeat);
      handleClose(state).catch(() => {});
    });
  });

  setInterval(() => {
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
}

main().catch(error => {
  // eslint-disable-next-line no-console
  console.error(error);
  process.exit(1);
});
