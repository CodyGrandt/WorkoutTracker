import { NextResponse } from "next/server";
import { prisma } from "../../../lib/prisma";
import { getDemoUser, toProfile } from "../../../lib/sessions";
import { isProfile } from "../../../lib/validate";

export async function PUT(req: Request) {
  const body: unknown = await req.json().catch(() => null);
  if (!isProfile(body)) return NextResponse.json({ error: "Profile is outside the supported ranges." }, { status: 422 });
  try {
    const user = await getDemoUser();
    const updated = await prisma.user.update({ where: { id: user.id }, data: body });
    return NextResponse.json(toProfile(updated));
  } catch {
    return NextResponse.json({ error: "Database unavailable." }, { status: 503 });
  }
}
