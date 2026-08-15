/**
 * Type definitions for CTRLPaste Durable Objects
 */

export interface HubConnection {
  socket: WebSocket;
  label: string;
  role: "host" | "guest";
}

export interface ConnectionState {
  hubId: string | null;
  deviceId: string | null;
}

export interface WorldClient {
  id: string;
  hub: {
    x: number;
    y: number;
    name: string;
    avatar: string;
    group?: string | null;
  } | null;
}

export interface HubRow {
  id: string;
  code: string;
  created_at: string;
  expires_at: string;
  status: string;
}

export interface DeviceRow {
  id: string;
  hub_id: string;
  label: string;
  role: "host" | "guest";
  connected: boolean;
  joined_at: string;
  last_seen_at: string;
}

export interface TransferRow {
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
}

export interface Env {
  HUB_DO: DurableObjectNamespace;
  DATABASE_URL: string;
}
