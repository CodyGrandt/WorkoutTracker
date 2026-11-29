import { NextResponse } from "next/server";
import { prisma } from "../../../../lib/prisma";
import { getDemoUser } from "../../../../lib/sessions";

export async function DELETE(_req: Request, { params }: { params: { id: string } }) {
  const id = Number(params.id);
  if (!Number.isInteger(id)) return NextResponse.json({ error: "Invalid session id." }, { status: 400 });
  try {
    const user = await getDemoUser();
    const { count } = await prisma.workoutSession.deleteMany({ where: { id, userId: user.id } });
    return count ? new NextResponse(null, { status: 204 }) : NextResponse.json({ error: "Not found." }, { status: 404 });
  } catch {
    return NextResponse.json({ error: "Database unavailable." }, { status: 503 });
  }
}
