// Shapes shared by the Next.js API routes and the browser. Everything is in kilograms (model units).

export interface Profile {
  bodyweightKg: number;
  age: number;
  sexBinary: 0 | 1;
  bench1rmKg: number;
}

export interface SetRecord {
  weightKg: number;
  reps: number;
  rpe: number;
}

export interface SavedSession {
  id: number;
  date: string; // YYYY-MM-DD
  loadKg: number;
  sessionVolumeKg: number;
  meanRpe: number;
  fatigueDropOff: number;
  daysUntilNext: number;
  prescribedLoadKg: number | null;
  volumeClassId: number | null;
  sets: SetRecord[];
}

export interface AppStateResponse {
  profile: Profile;
  sessions: SavedSession[]; // oldest first
}

export interface NewSessionRequest {
  date: string;
  daysUntilNext: number;
  sets: SetRecord[];
  prescribedLoadKg: number | null;
  volumeClassId: number | null;
}

// ---- Inference microservice contract: mirrors the Pydantic models in server/main.py ----

export interface PriorSession {
  days_ago: number;
  session_volume_kg: number;
  mean_rpe: number;
}

export interface WorkoutPayload {
  bodyweight_kg: number;
  age: number;
  sex_binary: 0 | 1;
  bench_1rm_baseline: number;
  session_volume_kg: number;
  mean_rpe: number;
  fatigue_drop_off: number;
  load_kg: number;
  days_until_next: number;
  history: PriorSession[];
}

export interface ClassProbability {
  volume_class_id: number;
  volume_class_label: string;
  probability: number;
}

export interface PredictResponse {
  prescribed_load_kg: number;
  volume_class_id: number;
  volume_class_label: string;
  class_probabilities: ClassProbability[];
  inference_time_ms: number;
}

export interface HealthResponse {
  inference: boolean;
  database: boolean;
}
