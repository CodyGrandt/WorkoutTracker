// Seeds 30 days of realistic bench-press history for the demo user, ending today.
// Uses the same capacity model as server/simulate.py (inverse Epley + carried-over fatigue),
// so the logged sessions sit inside the MLP's training domain. Deterministic: same data every run.
// If the inference service is running, each seeded session is also scored by the MLPs, exactly as if
// it had been logged through the app; otherwise the sessions are left unscored.
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const DEMO_EMAIL = "demo@example.com";
const ONE_RM_KG = 120;
const DAYS = 30;
const TRAINING_WEEKDAYS = new Set([1, 3, 5]); // Mon / Wed / Fri
const FATIGUE_DECAY_PER_DAY = 0.8;
const FATIGUE_CAPACITY_COST = 0.15;
const INFERENCE_URL = process.env.INFERENCE_URL ?? "http://127.0.0.1:8000";
const HISTORY_LEN = 3;
const MAX_HISTORY_DAYS = 14;

interface Seeded {
  id: number;
  date: Date;
  loadKg: number;
  volumeKg: number;
  meanRpe: number;
  dropOff: number;
  daysUntilNext: number;
}

// Small seeded PRNG (mulberry32) so the demo history is reproducible.
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const random = mulberry32(672);
const noise = (sd: number): number => (random() + random() + random() - 1.5) * sd * 2;
const roundToPlate = (kg: number): number => Math.round(kg / 2.5) * 2.5;
const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

function utcDay(offsetFromToday: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate() + offsetFromToday));
}

async function main(): Promise<void> {
  await prisma.user.deleteMany({ where: { email: DEMO_EMAIL } });
  const user = await prisma.user.create({
    data: { email: DEMO_EMAIL, sexBinary: 1, age: 27, bodyweightKg: 84, bench1rmKg: ONE_RM_KG },
  });

  const days = Array.from({ length: DAYS }, (_, i) => utcDay(i - DAYS + 1)).filter((d) =>
    TRAINING_WEEKDAYS.has(d.getUTCDay()),
  );

  const seeded: Seeded[] = [];
  let fatigue = 0.3;
  let intensity = 0.68;
  for (let i = 0; i < days.length; i++) {
    const date = days[i];
    const next = days[i + 1] ?? new Date(date.getTime() + 2 * 86_400_000);
    const gap = Math.round((next.getTime() - date.getTime()) / 86_400_000);

    const load = roundToPlate(ONE_RM_KG * intensity);
    let capacity = ONE_RM_KG * (1 - FATIGUE_CAPACITY_COST * fatigue);
    const nSets = 4 + (random() < 0.4 ? 1 : 0);
    const sets: { order: number; weightKg: number; reps: number; rpe: number }[] = [];
    for (let s = 0; s < nSets; s++) {
      const maxReps = Math.max(1, 30 * (capacity / load - 1));
      const reps = clamp(Math.round(Math.min(8, maxReps) + noise(0.4)), 1, 20);
      const rpe = clamp(Math.round((10 - (maxReps - reps) + noise(0.3)) * 2) / 2, 6, 10);
      sets.push({ order: s, weightKg: load, reps, rpe });
      capacity *= 1 - 0.006 * (rpe - 5);
    }

    const volume = sets.reduce((sum, s) => sum + s.weightKg * s.reps, 0);
    const meanRpe = sets.reduce((sum, s) => sum + s.rpe, 0) / sets.length;
    const dropOff = Math.max(0, ((sets[0].reps - sets[sets.length - 1].reps) / sets[0].reps) * 100);

    const created = await prisma.workoutSession.create({
      data: {
        userId: user.id,
        date,
        loadKg: load,
        sessionVolumeKg: volume,
        meanRpe: Math.round(meanRpe * 100) / 100,
        fatigueDropOff: Math.round(dropOff * 10) / 10,
        daysUntilNext: gap,
        sets: { create: sets },
      },
    });

    seeded.push({
      id: created.id,
      date,
      loadKg: load,
      volumeKg: volume,
      meanRpe: created.meanRpe,
      dropOff: created.fatigueDropOff,
      daysUntilNext: gap,
    });
    fatigue = (fatigue + 0.025 * (volume / ONE_RM_KG) * (meanRpe / 8) ** 2) * FATIGUE_DECAY_PER_DAY ** gap;
    intensity = clamp(intensity + 0.02 * (8 - meanRpe), 0.6, 0.85);
  }

  console.log(`Seeded ${days.length} bench sessions over ${DAYS} days for ${DEMO_EMAIL}`);
  await scoreWithInferenceService(user, seeded);
}

// Same payload the app sends (lib/types.ts WorkoutPayload); history = up to 3 prior sessions within 14 days.
async function scoreWithInferenceService(
  user: { bodyweightKg: number; age: number; sexBinary: number; bench1rmKg: number },
  seeded: Seeded[],
): Promise<void> {
  let scored = 0;
  for (const [i, s] of seeded.entries()) {
    const history = seeded
      .slice(0, i)
      .map((p) => ({ p, daysAgo: Math.round((s.date.getTime() - p.date.getTime()) / 86_400_000) }))
      .filter(({ daysAgo }) => daysAgo >= 1 && daysAgo <= MAX_HISTORY_DAYS)
      .sort((a, b) => a.daysAgo - b.daysAgo)
      .slice(0, HISTORY_LEN)
      .map(({ p, daysAgo }) => ({ days_ago: daysAgo, session_volume_kg: p.volumeKg, mean_rpe: p.meanRpe }));
    const payload = {
      bodyweight_kg: user.bodyweightKg,
      age: user.age,
      sex_binary: user.sexBinary,
      bench_1rm_baseline: user.bench1rmKg,
      session_volume_kg: s.volumeKg,
      mean_rpe: s.meanRpe,
      fatigue_drop_off: s.dropOff,
      load_kg: s.loadKg,
      days_until_next: s.daysUntilNext,
      history,
    };
    try {
      const res = await fetch(`${INFERENCE_URL}/predict`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(5_000),
      });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const out = (await res.json()) as { prescribed_load_kg: number; volume_class_id: number };
      await prisma.workoutSession.update({
        where: { id: s.id },
        data: { prescribedLoadKg: out.prescribed_load_kg, volumeClassId: out.volume_class_id },
      });
      scored++;
    } catch {
      console.log(`Inference service not reachable at ${INFERENCE_URL}; seeded sessions left unscored.`);
      console.log("Start it (uvicorn main:app --port 8000 in server/) and re-run `npx prisma db seed` to score them.");
      return;
    }
  }
  console.log(`Scored ${scored} seeded sessions with the MLP regressor and classifier`);
}

main().finally(() => prisma.$disconnect());
