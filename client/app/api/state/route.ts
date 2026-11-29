import { NextResponse } from "next/server";
import { getDemoUser, recentSessions, toProfile } from "../../../lib/sessions";
import type { AppStateResponse } from "../../../lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const user = await getDemoUser();
    const body: AppStateResponse = { profile: toProfile(user), sessions: await recentSessions(user.id) };
    return NextResponse.json(body);
  } catch {
    return NextResponse.json({ error: "Database unavailable. Start it with `npm run db`." }, { status: 503 });
  }
}
