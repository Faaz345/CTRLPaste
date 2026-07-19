import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { createHub } from "@/lib/db";
import { generateHubCode } from "@/lib/codes";
import { clientIp, fail, rateLimit, tooMany } from "@/lib/http";

export async function POST(request: Request) {
  if (!rateLimit(`hub-create:${clientIp(request)}`, 30, 60_000)) return tooMany();
  try {
    const id = randomUUID();
    let code = generateHubCode();
    let hub;
    // Extremely unlikely collision retry loop (unique constraint on code).
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        hub = await createHub(id, code);
        break;
      } catch (error) {
        if (attempt === 2) throw error;
        code = generateHubCode();
      }
    }
    if (!hub) throw new Error("Failed to create hub.");
    return NextResponse.json({ id: hub.id, code: hub.code, expiresAt: hub.expires_at });
  } catch (error) {
    return fail(error, "Failed to create hub.");
  }
}
