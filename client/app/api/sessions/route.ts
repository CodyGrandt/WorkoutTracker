import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { sessionAggregates } from "../../../lib/features";
import { prisma } from "../../../lib/prisma";
import { getDemoUser, toSavedSession } from "../../../lib/sessions";
import { isNewSessionRequest } from "../../../lib/validate";

// Save a logged session. Aggregates are recomputed here from the sets rather than trusted from the client.
export async function POST(req: Request) {
  const body: unknown = await req.json().catch(() => null);
  if (!isNewSessionRequest(body)) return NextResponse.json({ error: "Session data is invalid." }, { status: 422 });

  const agg = sessionAggregates(body.sets.map((s) => ({ weight: s.weightKg, reps: s.reps, rpe: s.rpe })));
  try {
    const user = await getDemoUser();
    const created = await prisma.workoutSession.create({
      data: {
        userId: user.id,
        date: new Date(`${body.date}T00:00:00Z`),
        loadKg: agg.load,
        sessionVolumeKg: agg.volume,
        meanRpe: agg.meanRpe,
        fatigueDropOff: agg.dropOff,
        daysUntilNext: body.daysUntilNext,
        prescribedLoadKg: body.prescribedLoadKg,
        volumeClassId: body.volumeClassId,
        sets: { create: body.sets.map((s, order) => ({ order, ...s })) },
      },
      include: { sets: true },
    });
    return NextResponse.json(toSavedSession(created), { status: 201 });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      return NextResponse.json({ error: `A session is already logged on ${body.date}.` }, { status: 409 });
    }
    return NextResponse.json({ error: "Database unavailable." }, { status: 503 });
  }
}
