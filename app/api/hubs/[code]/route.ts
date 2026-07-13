import { NextResponse } from "next/server";
import { getHubByCode, listDevices } from "@/lib/db";
import { normalizeHubCode } from "@/lib/codes";

export async function GET(_request: Request, { params }: { params: Promise<{ code: string }> }) {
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
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to look up hub." }, { status: 500 });
  }
}
