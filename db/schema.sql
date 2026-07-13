-- CTRLPaste temporary session schema (Neon Postgres).
-- All rows are ephemeral: hubs carry an expires_at TTL and cascading deletes
-- remove devices/transfers automatically when a hub is cleaned up.
-- No auth, no permanent storage: only metadata is persisted here. File bytes
-- are relayed directly over WebSocket and never written to this database.

create table if not exists hubs (
  id uuid primary key,
  code text not null unique,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'active'
);

create table if not exists devices (
  id uuid primary key,
  hub_id uuid not null references hubs(id) on delete cascade,
  label text not null,
  role text not null check (role in ('host', 'guest')),
  connected boolean not null default false,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

create table if not exists transfers (
  id uuid primary key,
  hub_id uuid not null references hubs(id) on delete cascade,
  sender_device_id uuid references devices(id) on delete set null,
  kind text not null default 'image',
  file_name text,
  mime_type text,
  byte_size bigint,
  -- Small (<~30KB) preview only. The original full-resolution bytes are never
  -- persisted anywhere -- they are relayed directly between devices that are
  -- connected at the same time and exist only in this table's TTL window.
  thumbnail_data text,
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);

-- Idempotent migration for databases created before thumbnail_data existed.
alter table transfers add column if not exists thumbnail_data text;

create index if not exists devices_hub_id_idx on devices (hub_id);
create index if not exists transfers_hub_id_idx on transfers (hub_id);
create index if not exists hubs_expires_at_idx on hubs (expires_at);
