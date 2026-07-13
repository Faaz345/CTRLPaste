import { NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { createHub } from "@/lib/db";
import { generateHubCode } from "@/lib/codes";

export async function POST() {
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
    return NextResponse.json({ error: error instanceof Error ? error.message : "Failed to create hub." }, { status: 500 });
  }
}
