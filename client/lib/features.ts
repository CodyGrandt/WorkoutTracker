// Session-level input features, computed the same way as server/simulate.py. Unit-agnostic:
// pass pounds to get pounds back (the UI), kilograms to get kilograms (the API routes).
export interface SetLike {
  weight: number;
  reps: number;
  rpe: number;
}

export interface SessionAggregates {
  volume: number; // sum of weight x reps
  meanRpe: number;
  dropOff: number; // % rep loss from the first set to the last
  load: number; // working weight (heaviest set)
}

export function sessionAggregates(sets: SetLike[]): SessionAggregates {
  const volume = sets.reduce((sum, s) => sum + s.weight * s.reps, 0);
  const meanRpe = sets.reduce((sum, s) => sum + s.rpe, 0) / sets.length;
  const first = sets[0].reps;
  const last = sets[sets.length - 1].reps;
  return {
    volume,
    meanRpe: Math.round(meanRpe * 100) / 100,
    dropOff: Math.round(Math.max(0, ((first - last) / first) * 100) * 10) / 10,
    load: Math.max(...sets.map((s) => s.weight)),
  };
}
