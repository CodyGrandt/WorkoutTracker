import type { Prisma } from "@prisma/client";
import { toIsoDate } from "./dates";
import { DEMO_EMAIL, prisma } from "./prisma";
import type { Profile, SavedSession } from "./types";

const DEFAULT_PROFILE = { sexBinary: 1, age: 27, bodyweightKg: 84, bench1rmKg: 120 };
const HISTORY_WINDOW_DAYS = 30;

type SessionWithSets = Prisma.WorkoutSessionGetPayload<{ include: { sets: true } }>;

// Single-user demo app: every request acts as the seeded demo lifter (created on first use if unseeded).
export function getDemoUser() {
  return prisma.user.upsert({ where: { email: DEMO_EMAIL }, update: {}, create: { email: DEMO_EMAIL, ...DEFAULT_PROFILE } });
}

export const toProfile = (u: { bodyweightKg: number; age: number; sexBinary: number; bench1rmKg: number }): Profile => ({
  bodyweightKg: u.bodyweightKg,
  age: u.age,
  sexBinary: u.sexBinary === 1 ? 1 : 0,
  bench1rmKg: u.bench1rmKg,
});

export const toSavedSession = (s: SessionWithSets): SavedSession => ({
  id: s.id,
  date: toIsoDate(s.date),
  loadKg: s.loadKg,
  sessionVolumeKg: s.sessionVolumeKg,
  meanRpe: s.meanRpe,
  fatigueDropOff: s.fatigueDropOff,
  daysUntilNext: s.daysUntilNext,
  prescribedLoadKg: s.prescribedLoadKg,
  volumeClassId: s.volumeClassId,
  sets: [...s.sets].sort((a, b) => a.order - b.order).map(({ weightKg, reps, rpe }) => ({ weightKg, reps, rpe })),
});

// The last 30 days of sessions (relative to the most recent one), oldest first.
export async function recentSessions(userId: number): Promise<SavedSession[]> {
  const latest = await prisma.workoutSession.findFirst({ where: { userId }, orderBy: { date: "desc" } });
  if (!latest) return [];
  const since = new Date(latest.date.getTime() - HISTORY_WINDOW_DAYS * 86_400_000);
  const rows = await prisma.workoutSession.findMany({
    where: { userId, date: { gt: since } },
    orderBy: { date: "asc" },
    include: { sets: true },
  });
  return rows.map(toSavedSession);
}
