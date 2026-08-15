# CTRLPaste Cloudflare Migration Plan

## Objective
Migrate CTRLPaste from Railway Node server to Cloudflare Workers while preserving all existing functionality.

## Target Architecture

```
Next.js Application (Client-Side)
        ↓
Cloudflare Worker (OpenNext Adapter)
        ↓
Durable Object (WebSocket Hibernation)
        ↓
Neon PostgreSQL (via @neondatabase/serverless)
```

## Components to Migrate

### 1. WebSocket Server → Durable Objects
**Current**: `server.js` lines 466-563 (WebSocketServer with ws library)
**Target**: Durable Object with WebSocket Hibernation API

**What to preserve:**
- Hub connection state (`hubConnections` Map)
- World presence (`worldClients` Map)  
- Message routing logic (14+ message types)
- Binary chunk relay (pure passthrough)
- Heartbeat/ping-pong system
- Graceful disconnect cleanup
- Socket limits per IP

### 2. HTTP Server → OpenNext
**Current**: Custom Node server with `createServer()` 
**Target**: OpenNext adapter handles this automatically

**Action**: Configure `open-next.config.ts` + update `next.config.mjs`

### 3. Database Access
**Current**: `pg` pool (Node-compatible)
**Target**: `@neondatabase/serverless` (Workers-compatible)

**Options:**
- A: Keep using `pg` via OpenNext compatibility shims (easiest, preserves code)
- B: Migrate to `@neondatabase/serverless` (more Cloudflare-native)

**Recommendation**: Start with Option A (minimal change), test connectivity, then optionally migrate to B if needed.

### 4. File Transfer Protocol
**Status**: Already Cloudflare-compatible ✓
- Binary WebSocket frames (not JSON/base64)
- 256KB chunk framing
- Incremental SHA-256 verification
- Pure passthrough relay (no buffering)

**No changes required** - Durable Objects support binary WebSocket frames natively.

## Files to Create

1. `open-next.config.ts` - OpenNext configuration
2. `wrangler.toml` - Cloudflare Worker configuration
3. `lib/durable-objects/hub-do.ts` - Durable Object implementation
4. `lib/durable-objects/interfaces.ts` - DO type definitions
5. Update `.gitignore` - Add Cloudflare build artifacts
6. Update `package.json` - Add deployment scripts

## Files to Modify

1. `next.config.mjs` - Add Cloudflare output configuration
2. `package.json` - Add `cf:deploy`, `cf:dev` scripts
3. `lib/db.ts` - Add Workers-compatible pool fallback
4. `server.js` - Mark as Node-only (keep for local dev only)

## Environment Variables

**Required in Cloudflare Dashboard:**
- `DATABASE_URL` - Neon PostgreSQL connection string
- `GOOGLE_CLIENT_ID` (optional) - Google OAuth client ID
- `NEXT_PUBLIC_GOOGLE_CLIENT_ID` (optional) - Same client ID for browser

**Bind in wrangler.toml:**
- Durable Object namespace binding

## Development Workflow

**Local (Node):**
```bash
npm run dev          # Uses server.js (current behavior)
npm run build        # Next.js production build
npm run start        # Node production server
```

**Cloudflare Preview:**
```bash
npm run cf:dev       # Wrangler dev with OpenNext
```

**Deployment:**
```bash
npm run cf:deploy    # wrangler deploy
```

## Testing Checklist

- [ ] Local dev starts without errors
- [ ] Production build succeeds
- [ ] OpenNext build completes
- [ ] Cloudflare local preview runs
- [ ] WebSocket connection establishes
- [ ] Hub creation via API works
- [ ] QR pairing functions correctly
- [ ] Binary file transfer completes
- [ ] Transfer progress tracking works
- [ ] Disconnect/reconnect behavior preserved
- [ ] Type checking passes
- [ ] Linting passes

## Phases

### Phase 1: Infrastructure Setup
1. Install `opennextcloudflare` + `wrangler`
2. Create `open-next.config.ts`
3. Create `wrangler.toml`
4. Update `next.config.mjs`
5. Add deployment scripts to `package.json`

### Phase 2: Durable Object Implementation
1. Port WebSocket server logic to DO
2. Implement WebSocket Hibernation API
3. Preserve message routing exactly
4. Maintain heartbeat/disconnect handlers
5. Test binary chunk relay

### Phase 3: Database Compatibility
1. Test `pg` pool with OpenNext
2. If fails, add `@neondatabase/serverless` fallback
3. Ensure schema bootstrap works
4. Verify API routes still function

### Phase 4: Testing & Validation
1. Run local dev (Node)
2. Run Cloudflare preview
3. Test all message types
4. Test file transfers (large + small)
5. Test pairing flow
6. Test disconnection scenarios

### Phase 5: Git & Deployment Prep
1. Verify all local changes preserved
2. Clean build artifacts from staging
3. Update `.gitignore` if needed
4. Create final commit
5. Push to GitHub (user triggers actual deployment)

## Risk Mitigation

**Risk**: `pg` library incompatible with Workers
**Mitigation**: Have `@neondatabase/serverless` ready as fallback

**Risk**: Binary frame size limitations
**Mitigation**: Test with files >100MB before deployment

**Risk**: WebSocket hibernation breaks real-time behavior
**Mitigation**: Keep hibernation disabled initially, enable after testing

**Risk**: Existing local changes lost
**Mitigation**: Verify git status before/after, never reset working tree

## Success Criteria

✓ CTRLPaste deploys to Cloudflare Workers
✓ All existing features work identically
✓ No UI/UX changes visible to users
✓ Binary transfer protocol unchanged
✓ Pairing/QR flow identical
✓ Local development still works
✓ All uncommitted local changes included in final commit
