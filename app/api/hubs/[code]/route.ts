import { NextResponse } from "next/server";
import { getHubByCode, listDevices } from "@/lib/db";
import { normalizeHubCode } from "@/lib/codes";
import { clientIp, fail, rateLimit, tooMany } from "@/lib/http";

export async function GET(request: Request, { params }: { params: Promise<{ code: string }> }) {
  // Guessing hub codes is the only way to find an active session, so throttle
  // lookups per IP to keep the 8-char code space from being brute-forced.
  if (!rateLimit(`hub-lookup:${clientIp(request)}`, 60, 60_000)) {
    return NextResponse.json({ error: "Too many requests — please wait a moment and try again." }, { status: 429 });
  }
  try {
    const { code } = await params;
    const hub = await getHubByCode(normalizeHubCode(code));
    if (!hub) {
      return NextResponse.json({ error: "This hub code doesn't match any active session." }, { status: 404 });
    }
    const devices = await listDevices(hub.id);
    return NextResponse.json({
      code: hub.code,
      expiresAt: hub.expires_at,
      devices: devices.map(device => ({ id: device.id, label: device.label, role: device.role, connected: device.connected })),
    });
  } catch (error) {
    return fail(error, "Failed to look up hub.");
  }
}
