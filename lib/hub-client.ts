export type HubSummary = { code: string; expiresAt: string; devices?: { id: string; label: string; role: "host" | "guest"; connected: boolean }[] };

export async function createHubRequest(): Promise<HubSummary> {
  const response = await fetch("/api/hubs", { method: "POST" });
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Failed to create hub.");
  return body;
}

export async function fetchHubRequest(code: string): Promise<HubSummary> {
  const response = await fetch(`/api/hubs/${encodeURIComponent(code)}`);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || "Hub not found.");
  return body;
}
