import { atom, selector } from "recoil";
import { daysBetween, isIsoDate, todayIso } from "../lib/dates";
import { sessionAggregates } from "../lib/features";
import type { SavedSession, WorkoutPayload } from "../lib/types";

// The UI works in pounds; the model and database work in kilograms (OpenPowerlifting), so
// payloadState converts to kg before a request and the panels convert results back.
export const KG_PER_LB = 0.45359237;
export const kgToLb = (kg: number): number => kg / KG_PER_LB;
export const lbToKg = (lb: number): number => lb * KG_PER_LB;

export const HISTORY_LEN = 3; // mirrors server/features.py
export const MAX_HISTORY_DAYS = 14; // mirrors NO_SESSION_DAYS_AGO in server/features.py

export interface LifterProfile {
  bodyweight_lb: number;
  age: number;
  sex_binary: 0 | 1;
  bench_1rm_lb: number;
}

export interface WorkoutSet {
  id: number;
  weightLb: number;
  reps: number;
  rpe: number;
}

export interface SessionFeatures {
  session_volume_lb: number;
  mean_rpe: number;
  fatigue_drop_off: number;
  load_lb: number;
}

// A saved session as the model sees it relative to the session being logged.
export interface HistoryEntry {
  session: SavedSession;
  daysAgo: number;
}

export type NumericProfileField = Exclude<keyof LifterProfile, "sex_binary">;
export type NumericSetField = Exclude<keyof WorkoutSet, "id">;

interface FieldSpec<K> {
  key: K;
  label: string;
  unit?: string;
  step: number;
  min: number;
  max: number;
}

// Ranges mirror the Pydantic bounds in server/main.py (the model's training domain), converted to lb.
export const PROFILE_FIELDS: FieldSpec<NumericProfileField>[] = [
  { key: "bodyweight_lb", label: "Bodyweight", unit: "lb", step: 1, min: 89, max: 440 },
  { key: "age", label: "Age", step: 1, min: 16, max: 80 },
  { key: "bench_1rm_lb", label: "Bench 1RM", unit: "lb", step: 5, min: 45, max: 725 },
];

export const SET_FIELDS: FieldSpec<NumericSetField>[] = [
  { key: "weightLb", label: "Weight", unit: "lb", step: 5, min: 2.5, max: 725 },
  { key: "reps", label: "Reps", step: 1, min: 1, max: 20 },
  { key: "rpe", label: "RPE", step: 0.5, min: 6, max: 10 },
];

export const DAYS_UNTIL_NEXT = { min: 1, max: 7 };
export const MAX_SETS = 12;
export const MAX_SESSION_VOLUME_LB = 22000; // server cap is 10,000 kg
export const MAX_RELATIVE_VOLUME = 50;

export const profileState = atom<LifterProfile>({
  key: "profile",
  default: { bodyweight_lb: 185, age: 27, sex_binary: 1, bench_1rm_lb: 265 },
});

export const setsState = atom<WorkoutSet[]>({
  key: "sets",
  default: [
    { id: 1, weightLb: 175, reps: 8, rpe: 7.5 },
    { id: 2, weightLb: 175, reps: 8, rpe: 8 },
    { id: 3, weightLb: 175, reps: 7, rpe: 8.5 },
    { id: 4, weightLb: 175, reps: 6, rpe: 9 },
  ],
});

// Saved sessions loaded from PostgreSQL (via /api/state), oldest first.
export const sessionsState = atom<SavedSession[]>({ key: "sessions", default: [] });
export const sessionDateState = atom<string>({ key: "sessionDate", default: todayIso() });
export const daysUntilNextState = atom<number>({ key: "daysUntilNext", default: 2 });

// The (up to) three most recent saved sessions in the 14 days before the session being logged.
export const historyState = selector<HistoryEntry[]>({
  key: "history",
  get: ({ get }) => {
    const date = get(sessionDateState);
    if (!isIsoDate(date)) return [];
    return get(sessionsState)
      .map((session) => ({ session, daysAgo: daysBetween(session.date, date) }))
      .filter((h) => h.daysAgo >= 1 && h.daysAgo <= MAX_HISTORY_DAYS)
      .sort((a, b) => a.daysAgo - b.daysAgo)
      .slice(0, HISTORY_LEN);
  },
});

// Session-level input features from the logged sets (same formulas as server/simulate.py).
// A cleared input is NaN, which propagates so the UI can show "—" instead of a silently wrong number.
export const sessionFeaturesState = selector<SessionFeatures>({
  key: "sessionFeatures",
  get: ({ get }) => {
    const agg = sessionAggregates(get(setsState).map((s) => ({ weight: s.weightLb, reps: s.reps, rpe: s.rpe })));
    return { session_volume_lb: agg.volume, mean_rpe: agg.meanRpe, fatigue_drop_off: agg.dropOff, load_lb: agg.load };
  },
});

export const payloadState = selector<WorkoutPayload>({
  key: "payload",
  get: ({ get }) => {
    const p = get(profileState);
    const f = get(sessionFeaturesState);
    return {
      bodyweight_kg: lbToKg(p.bodyweight_lb),
      age: p.age,
      sex_binary: p.sex_binary,
      bench_1rm_baseline: lbToKg(p.bench_1rm_lb),
      session_volume_kg: lbToKg(f.session_volume_lb),
      mean_rpe: f.mean_rpe,
      fatigue_drop_off: f.fatigue_drop_off,
      load_kg: lbToKg(f.load_lb),
      days_until_next: get(daysUntilNextState),
      history: get(historyState).map(({ session, daysAgo }) => ({
        days_ago: daysAgo,
        session_volume_kg: session.sessionVolumeKg,
        mean_rpe: session.meanRpe,
      })),
    };
  },
});

const outOfRange = (value: number, min: number, max: number): boolean =>
  Number.isNaN(value) || value < min || value > max;

// Client-side copy of the server's validation, so invalid input is explained before any request is sent.
export const validationErrorsState = selector<string[]>({
  key: "validationErrors",
  get: ({ get }) => {
    const profile = get(profileState);
    const sets = get(setsState);
    const errors: string[] = [];
    for (const f of PROFILE_FIELDS) {
      if (outOfRange(profile[f.key], f.min, f.max)) errors.push(`${f.label} must be between ${f.min} and ${f.max}${f.unit ? ` ${f.unit}` : ""}.`);
    }
    if (!isIsoDate(get(sessionDateState))) errors.push("Pick a session date.");
    const daysUntilNext = get(daysUntilNextState);
    if (outOfRange(daysUntilNext, DAYS_UNTIL_NEXT.min, DAYS_UNTIL_NEXT.max) || !Number.isInteger(daysUntilNext)) {
      errors.push(`Next session must be a whole number of days from ${DAYS_UNTIL_NEXT.min} to ${DAYS_UNTIL_NEXT.max}.`);
    }
    sets.forEach((s, i) => {
      for (const f of SET_FIELDS) {
        if (outOfRange(s[f.key], f.min, f.max)) errors.push(`Set ${i + 1}: ${f.label} must be between ${f.min} and ${f.max}${f.unit ? ` ${f.unit}` : ""}.`);
      }
      if (Number.isFinite(s.reps) && !Number.isInteger(s.reps)) errors.push(`Set ${i + 1}: Reps must be a whole number.`);
    });
    if (errors.length > 0) return errors;

    const { session_volume_lb } = get(sessionFeaturesState);
    if (session_volume_lb > MAX_SESSION_VOLUME_LB) {
      errors.push(`Session volume must be at most ${MAX_SESSION_VOLUME_LB.toLocaleString("en-US")} lb.`);
    } else if (session_volume_lb / profile.bench_1rm_lb > MAX_RELATIVE_VOLUME) {
      errors.push(`Session volume must be at most ${MAX_RELATIVE_VOLUME}× your bench 1RM.`);
    }
    return errors;
  },
});

// Saving is blocked (inference is not) when the date already has a logged session.
export const duplicateDateState = selector<boolean>({
  key: "duplicateDate",
  get: ({ get }) => {
    const date = get(sessionDateState);
    return get(sessionsState).some((s) => s.date === date);
  },
});
