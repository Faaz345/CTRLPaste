# Technical Debt & Known Issues

This document is a working audit of CTRLPaste's current implementation, focused on the
realtime hub/transfer engine (`server.js`, `lib/use-hub-connection.ts`,
`lib/transfer-protocol.ts`, `lib/sha256-stream.ts`) and its supporting DB/API layer
(`lib/db.ts`, `app/api/hubs/**`, `db/schema.sql`).

Its purpose is to give whoever picks this codebase up next (a future session, a different
model, or a human) a head start: a list of things that are *known* to be imperfect, so they
aren't rediscovered from scratch. Nothing in here is urgent/broken in the sense of a bug —
confirmed bugs found during the last audit pass were fixed directly in code, not just logged
here (see "Recently fixed" at the bottom for that record).

## Known limitations

- **20GB soft ceiling, browser-memory-bound in practice.** `MAX_TRANSFER_BYTES` in
  `lib/transfer-protocol.ts` is a sanity cap, not a real scalability guarantee. The sender
  streams in bounded chunks (memory-safe), but the *receiver* currently buffers all received
  chunks as an array of `Uint8Array` (`ReceiveState.parts` in `lib/use-hub-connection.ts`)
  and only turns them into a `Blob` at the very end. For multi-GB files this means the
  receiving tab's JS heap holds the entire file before a download link exists. There is no
  File System Access API (`showSaveFilePicker` + streaming writes) fallback, so real-world
  transfer size is bounded by browser tab memory, not by the protocol.
- **No resumable receiver state across a full page reload.** `ReceiveState` (partial chunks,
  running hash, offsets) lives only in a `useRef` inside `useHubConnection`. If the receiving
  tab is closed/reloaded mid-transfer, all progress is lost with no way to resume — the
  sender has no idea the receiver restarted, and will eventually finish sending into a socket
  that reports no matching in-flight receive state.
- **Thumbnails don't survive a server restart or a receiver joining after send.** Thumbnails
  are now delivered purely as a live `transfer-thumbnail` WebSocket control message
  (`server.js` `handleRelayedControl`); `insertTransfer` always persists `thumbnailData: null`
  (see `server.js` `handleTransferStart` and `lib/db.ts` `insertTransfer`). Before the
  streaming-pipeline rewrite, thumbnails were persisted to `transfers.thumbnail_data` and
  survived reconnects/restarts. Now, any device that wasn't connected at the moment the
  thumbnail was generated (e.g. it joins the hub later, or the server restarts) will only ever
  see a generic file-kind icon for that transfer, even though `db/schema.sql` still has the
  `thumbnail_data` column ready to store it. This is a silent regression relative to the old
  behavior, not a crash.
- **No true multi-receiver fan-out accounting.** `broadcastToHub`/`broadcastBinaryToHub` in
  `server.js` send to every other device in the hub indiscriminately. If three devices are in
  one hub, one sender's upload becomes 2x the outbound relay bandwidth server-side, and any of
  the two receivers can independently ack/fail/pause the same transfer without the others
  knowing (there is only one `TransferRecord` per transfer per client, not per
  sender-receiver pair). This is fine for the "two devices, one hub" happy path this app is
  designed around, but is a real limitation the moment more than 2 devices join the same hub.
- **Pause/resume is best-effort and not authoritative.** `pauseTransfer`/`resumeTransfer`
  (`lib/use-hub-connection.ts`) just flip a local `Set` the sending loop polls, and fire an
  informational broadcast. There's no server-side acknowledgment that pause actually took
  effect, and a paused sender still holds its socket/backpressure state — nothing frees
  server or client resources while "paused" beyond stopping new chunk sends.
- **Duplicate detection is name+size+lastModified only.** `fileSignature()` in `lib/image.ts`
  is not a content hash, so two different files that happen to share name/size/mtime are
  treated as duplicates, and a truly identical file re-picked after being modified-then-reverted
  won't be flagged if `lastModified` changed. This is a UX nicety, not correctness-critical,
  but worth knowing it's heuristic.

## Potential scalability issues

- **In-memory hub/connection state is per-process and unclustered.** `hubConnections` (a
  plain `Map` in `server.js`) only exists in the single Node process running `server.js`.
  There is no pub/sub layer (Redis, etc.) backing device presence or transfer relay, so this
  cannot be horizontally scaled behind a load balancer with multiple app instances — a sender
  and receiver must land on the *same* process. Fine for the current single-instance deployment
  model; a blocker the moment this needs to scale beyond one machine.
- **Every relayed frame (binary chunks *and* JSON control messages) is fanned out
  synchronously in a `for` loop over hub connections** (`broadcastToHub`,
  `broadcastBinaryToHub`). For a hub with many connected devices this is O(n) per chunk with
  no batching/coalescing, all on the same event-loop tick. Currently bounded by hubs
  realistically having 2-3 devices; would need a real fan-out strategy for larger rooms.
- **`Pool({ max: 5 })` in both `server.js` and `lib/db.ts`.** Two independent connection
  pools (see "Code smells" below) each capped at 5 connections. Every transfer chunk ack,
  pause/resume, and heartbeat-driven `extendHubExpiry` call goes through the pool. On a busy
  multi-hub server this could contend; there's no query batching or debouncing of
  `extendHubExpiry` (it's called on essentially every transfer-related message).
- **`sweepExpiredHubs()` runs a `delete ... returning` over the whole `hubs` table every 60s**
  (`SWEEP_INTERVAL_MS` in `server.js`). Fine at low hub volume; at high volume this is an
  unindexed-scan-shaped query pattern worth revisiting (there is an index on `expires_at`, so
  it should be acceptable, but it's a full sweep rather than a scheduled/queued expiry).
- **Unbounded growth of `sentSignaturesRef` for the lifetime of a connected session.**
  (`lib/use-hub-connection.ts`) It's a `Set<string>` of every file signature ever sent this
  session, used only for the "sent again" duplicate hint. It's small per entry, but never
  pruned — a long-lived session sending thousands of files will accumulate thousands of
  strings with no eviction.

## Code smells

- **The DB access layer is duplicated wholesale.** `lib/db.ts` and `server.js` each define
  their own `getPool`, `ensureSchema`, `getHubByCode`, `extendHubExpiry`, `listDevices`,
  `upsertDevice`, `markDeviceConnection`, `insertTransfer`, `markTransferDelivered`,
  `markTransferFailed`, `deleteTransfer`, `listTransfers`, and `sweepExpiredHubs` —
  effectively line-for-line the same SQL, twice, in two files that must be kept in sync by
  hand. `server.js` cannot `import` `lib/db.ts` directly since it's a plain Node script
  (not run through Next's TS pipeline), which is presumably why this happened, but it is a
  real maintenance hazard: a schema or query change made in one file and not the other will
  silently drift.
- **`server.js` is a single 400+ line file mixing HTTP bootstrapping, WebSocket protocol
  handling, DB access, and hub lifecycle/presence logic** with no separation into modules.
  Given it can't `import` TS directly, at minimum the DB queries and the WS message-type
  handlers could be split into separate `.js` files under a `server/` directory.
- **`lib/use-hub-connection.ts` is a single ~830-line hook** doing socket lifecycle,
  reconnect/backoff, the entire sender chunking loop, the entire receiver reassembly/ack
  loop, and transfer CRUD (pause/resume/cancel/retry/delete) all in one `useCallback`-heavy
  function body. It works, but any further feature work here will be hard to review/test in
  isolation. This is the single largest refactor candidate in the codebase.
- **Type-unsafe message parsing throughout the WebSocket message switch.** Every case in
  `lib/use-hub-connection.ts`'s `"message"` listener does `message as { ... }` casts with no
  runtime validation. A malformed or unexpected payload (from a buggy future server change,
  or a hostile client sharing a hub) is trusted at the type level with no schema check
  (e.g. zod) at the boundary.
- **Silent `catch {}` blocks in multiple places** (e.g. the thumbnail-send `.catch(() => {})`
  in `sendFile`, `markDeviceConnection` failures in `handleClose`) swallow errors with no
  logging. Acceptable for genuinely best-effort paths, but makes production debugging harder
  than it needs to be — there's no structured logging anywhere in `server.js` beyond a few
  `console.error`/`console.warn` calls.
- **Magic numbers scattered without shared constants** — e.g. `HEARTBEAT_INTERVAL_MS`,
  `SWEEP_INTERVAL_MS`, `ACK_INTERVAL_BYTES`, `BUFFERED_AMOUNT_LIMIT`, `DEFAULT_CHUNK_BYTES`
  are each defined once in their own file with no shared "tuning constants" module, so
  tuning the pipeline for a different network profile means hunting across 3+ files.

## Areas that should be refactored later

- **Split `lib/use-hub-connection.ts` into focused units**: a socket/reconnect layer, a
  sender-chunking module, a receiver-reassembly module, and a thin hook that wires them
  together and exposes the public API. This would make the sender/receiver logic
  independently unit-testable (currently there are no automated tests for any of this).
- **Unify the DB layer.** Either convert `server.js` to run through a TS-aware entry point
  so it can import `lib/db.ts` directly, or extract the shared SQL into a `.js`-only module
  that both `server.js` and the Next API routes import, eliminating the duplication called
  out above.
- **Add a receiver-side streaming sink.** Replace the `Uint8Array[]` accumulation in
  `ReceiveState.parts` with a File System Access API writable stream when available (with the
  current in-memory `Blob` assembly kept only as the fallback for browsers without that API).
  This is the single change that would most directly deliver on "predictable memory usage"
  for the receiving side at very large file sizes.
- **Introduce runtime validation for WebSocket messages** (e.g. a small zod schema per
  message type) instead of blind `as` casts, on both the client (`lib/use-hub-connection.ts`)
  and server (`server.js`) sides.
- **Extract shared tuning constants** (chunk size, ack interval, heartbeat/sweep intervals,
  reconnect backoff schedule) into one module imported by both client and server code, so
  they can't drift out of sync the way `MAX_TRANSFER_BYTES` already has to be manually kept
  in sync between `server.js` and `lib/transfer-protocol.ts` (see comments in both files
  pointing at each other).
- **Per-hub transfer/device limits.** There's currently no cap on how many devices can join
  one hub or how many concurrent transfers one hub can have in flight; both are implicitly
  bounded only by client-side `MAX_CONCURRENT_TRANSFERS` (which only limits *one client's own*
  concurrency, not the hub's).

## Performance bottlenecks

- **Pure-JS SHA-256 hashing on both ends of every transfer.** `lib/sha256-stream.ts` exists
  specifically because `crypto.subtle.digest` has no incremental/streaming API, but pure JS
  hashing is meaningfully slower than native/WASM implementations for very large files. This
  runs on the main thread on both sender and receiver, chunk by chunk — not blocking enough to
  freeze the UI (each `update()` call is bounded to one chunk), but it is real, avoidable CPU
  work that a WASM SHA-256 (or `crypto.subtle` if/when it grows a streaming API) would remove.
- **No Web Worker offload.** All chunk reading (`file.slice().arrayBuffer()`), hashing, and
  Blob assembly happen on the main thread. On lower-end devices with very large files, this
  can compete with UI responsiveness even though the design otherwise avoids blocking reads.
- **Ack cadence is byte-count-based, not time-based.** `ACK_INTERVAL_BYTES` (2MB) in
  `lib/use-hub-connection.ts` means on a very slow connection, acks (and therefore the
  sender's resume checkpoint) may lag far behind wall-clock time, while on a very fast LAN
  transfer it may send more acks than useful. A hybrid byte-or-time interval would be more
  robust across network conditions.
- **`waitForDrain` polls `bufferedAmount` on a fixed 30ms timer** (`lib/use-hub-connection.ts`)
  rather than using any event-driven backpressure signal. Functionally fine, but it's a busy-
  poll rather than a push notification (the WebSocket API doesn't offer one, so this is a
  reasonable tradeoff, just worth flagging as a polling loop rather than truly efficient).

## Security considerations

- **No authentication or per-hub authorization on transfer control messages.** Any client
  that has joined a hub (which only requires knowing the hub code) can send a
  `transfer-complete`, `transfer-failed`, or `transfer-delete` for *any* `transferId`, not
  just ones it's a party to — `server.js`'s handlers for these only check that the sender has
  joined *some* hub (`state.hubId`/`state.deviceId`), not that the `transferId` belongs to
  that hub or that device. A malicious hub guest could mark another device's in-flight
  transfer as failed/delivered or delete its DB row.
- **Hub codes are the only access control, and are not rate-limited.** `lib/codes.ts`
  generates an 8-character code from a 32-character alphabet (~1.1 trillion combinations),
  which is reasonable entropy for guessing, but neither the `GET /api/hubs/[code]` route nor
  the WebSocket `hello` handler rate-limits lookup/join attempts per IP. This isn't
  practically brute-forceable given the keyspace, but there's no defense-in-depth here either.
- **No rate limiting on hub creation.** `POST /api/hubs` can be called repeatedly with no
  throttling, allowing unbounded `hubs` row creation (each with cascading `devices`/
  `transfers` rows) until the 60-minute TTL sweep catches up.
- **`ssl: { rejectUnauthorized: false }` on the Postgres connection** in both
  `server.js` and `lib/db.ts`. This disables certificate validation for the DB connection,
  which is a common pragmatic choice for some managed Postgres providers' self-signed
  certs, but it does mean the DB connection is vulnerable to MITM if the network path to the
  database is ever untrusted. Worth revisiting if the deployment target changes.
- **No file-type/content validation on transfers.** Any file kind, any MIME type is relayed
  as-is; `lib/file-kind.ts` classification is purely cosmetic (icon selection) and has no
  bearing on what's allowed through. This is by design for a generic file-transfer tool, but
  worth stating explicitly: there is no malware scanning, no MIME sniffing/allowlist, nothing
  server-side inspects transferred bytes at all (by design — the server never buffers them).
- **`thumbnailDataUrl` and file names are relayed and stored without size/content
  sanitization.** A malicious sender could send an oversized "thumbnail" data URL as a
  control message (`transfer-thumbnail`) with no size cap enforced server- or client-side
  beyond the general WebSocket `maxPayload` (4MB) in `server.js`. Not currently exploitable
  beyond wasting some bandwidth/memory, but there's no explicit cap on thumbnail payload size.

## Recently fixed (for context — not open items)

A prior audit pass found and fixed several concrete bugs in the transfer engine; listed here
so they aren't mistaken for open issues or rediscovered:

- Checksum corruption: the sender could hash a chunk's bytes before its send was confirmed,
  double-counting that range in the final SHA-256 if a backpressure/drain check found the
  socket closed and the loop retried the same offset. Fixed by moving `hasher.update()` to
  only run once the send is committed.
- Stale-socket event races: a superseded `WebSocket` instance's `close`/`message`/`error`
  listeners could still fire after `openSocket()` had already moved `socketRef.current` to a
  newer socket, risking duplicate reconnect scheduling. Fixed with an identity guard
  (`if (socketRef.current !== socket) return;`) in each listener.
- Reconnect wiping live transfer state: the `"welcome"` handler used to replace the entire
  client-side transfer map with DB history on every reconnect, discarding any in-flight
  transfer's live progress and (due to a status-mapping bug) mislabeling non-delivered
  transfers as "complete". Fixed to merge history into (never replace) the live map, and to
  map anything other than `"delivered"` to `"failed"` instead of a false `"complete"`.
- Memory leaks: completed outgoing transfers kept their full `File` reference and ack-tracking
  entry alive for the rest of the session; receiver-side byte gaps (e.g. from a brief
  disconnect) were silently dropped forever, permanently stalling that transfer while leaking
  its buffered bytes. Both fixed — completed sends now release their `File`/ack state, and an
  unrecoverable receive gap now fails the transfer and frees its buffer instead of hanging.
- Premature `transfer-start` send: `sendFile` only checked `WebSocket.readyState === OPEN`
  before sending, not whether the hub-join handshake (`hello` → `welcome`) had actually
  completed server-side, which could get a freshly-issued transfer silently rejected and
  stuck. Fixed to also require the handshake-complete flag.
