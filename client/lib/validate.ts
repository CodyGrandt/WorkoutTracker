// Runtime checks for untrusted JSON (request bodies on the server, responses in the browser).
// Bounds are the model's training domain, matching server/main.py.
import { isIsoDate } from "./dates";
import type { AppStateResponse, NewSessionRequest, PredictResponse, Profile, SetRecord } from "./types";

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const inRange = (v: unknown, min: number, max: number): v is number =>
  typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const isInt = (v: unknown, min: number, max: number): v is number => inRange(v, min, max) && Number.isInteger(v);

export const LIMITS_KG = {
  bodyweight: [40, 200],
  age: [16, 80],
  bench1rm: [20, 330],
  setWeight: [1, 330],
  reps: [1, 20],
  rpe: [6, 10],
  daysUntilNext: [1, 7],
  maxSets: 12,
} as const;

export function isProfile(v: unknown): v is Profile {
  return (
    isObject(v) &&
    inRange(v.bodyweightKg, ...LIMITS_KG.bodyweight) &&
    isInt(v.age, ...LIMITS_KG.age) &&
    (v.sexBinary === 0 || v.sexBinary === 1) &&
    inRange(v.bench1rmKg, ...LIMITS_KG.bench1rm)
  );
}

const isSetRecord = (v: unknown): v is SetRecord =>
  isObject(v) &&
  inRange(v.weightKg, ...LIMITS_KG.setWeight) &&
  isInt(v.reps, ...LIMITS_KG.reps) &&
  inRange(v.rpe, ...LIMITS_KG.rpe);

export function isNewSessionRequest(v: unknown): v is NewSessionRequest {
  return (
    isObject(v) &&
    isIsoDate(v.date) &&
    isInt(v.daysUntilNext, ...LIMITS_KG.daysUntilNext) &&
    Array.isArray(v.sets) &&
    v.sets.length >= 1 &&
    v.sets.length <= LIMITS_KG.maxSets &&
    v.sets.every(isSetRecord) &&
    (v.prescribedLoadKg === null || inRange(v.prescribedLoadKg, 0, 500)) &&
    (v.volumeClassId === null || isInt(v.volumeClassId, 0, 2))
  );
}

export function isPredictResponse(v: unknown): v is PredictResponse {
  return (
    isObject(v) &&
    typeof v.prescribed_load_kg === "number" &&
    typeof v.volume_class_id === "number" &&
    typeof v.volume_class_label === "string" &&
    typeof v.inference_time_ms === "number" &&
    Array.isArray(v.class_probabilities) &&
    v.class_probabilities.every(
      (p) => isObject(p) && typeof p.volume_class_id === "number" && typeof p.probability === "number",
    )
  );
}

export function isAppStateResponse(v: unknown): v is AppStateResponse {
  return isObject(v) && isProfile(v.profile) && Array.isArray(v.sessions);
}

// FastAPI 422 bodies look like {"detail": [{"loc": [..., "field"], "msg": "..."}]}; our routes send {"error": "..."}.
export function describeError(status: number, body: unknown): string {
  if (isObject(body) && Array.isArray(body.detail)) {
    return body.detail
      .map((d) => (isObject(d) ? `${String(Array.isArray(d.loc) ? d.loc[d.loc.length - 1] : "input")}: ${String(d.msg)}` : ""))
      .join("; ");
  }
  if (isObject(body) && typeof body.error === "string") return body.error;
  return `Request failed (${status})`;
}
