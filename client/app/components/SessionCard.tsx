"use client";

import { useRecoilState, useRecoilValue } from "recoil";
import { formatShortDate } from "../../lib/dates";
import {
  DAYS_UNTIL_NEXT,
  MAX_SETS,
  type NumericSetField,
  SET_FIELDS,
  daysUntilNextState,
  duplicateDateState,
  sessionDateState,
  sessionFeaturesState,
  setsState,
} from "../state";
import { displayNumber, formatNumber, parseNumber } from "./inputs";
import { Card, Field, Stat, buttonClass, inputClass } from "./ui";

export default function SessionCard() {
  const [sets, setSets] = useRecoilState(setsState);
  const [date, setDate] = useRecoilState(sessionDateState);
  const [daysUntilNext, setDaysUntilNext] = useRecoilState(daysUntilNextState);
  const duplicate = useRecoilValue(duplicateDateState);
  const f = useRecoilValue(sessionFeaturesState);

  const updateSet = (id: number, key: NumericSetField, value: number) =>
    setSets(sets.map((s) => (s.id === id ? { ...s, [key]: value } : s)));
  const addSet = () => {
    const last = sets[sets.length - 1];
    setSets([...sets, { ...last, id: sets.reduce((max, s) => Math.max(max, s.id), 0) + 1 }]);
  };

  return (
    <Card title="Today's bench session" subtitle="Log each working set; features update as you type">
      <div className="mb-4 grid grid-cols-2 gap-3">
        <Field label="Session date">
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={`${inputClass} [color-scheme:dark]`} />
        </Field>
        <Field label="Next bench session in" unit="days">
          <input
            type="number"
            step={1}
            min={DAYS_UNTIL_NEXT.min}
            max={DAYS_UNTIL_NEXT.max}
            value={displayNumber(daysUntilNext)}
            onChange={(e) => setDaysUntilNext(parseNumber(e.target.value))}
            className={inputClass}
          />
        </Field>
      </div>
      {duplicate && (
        <p className="mb-4 rounded-lg border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
          A session is already logged on {formatShortDate(date)}. You can still run inference, but pick another date to save.
        </p>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-[11px] uppercase tracking-wider text-zinc-500">
              <th className="w-10 pb-2 font-medium">Set</th>
              {SET_FIELDS.map((col) => (
                <th key={col.key} className="pb-2 pr-2 font-medium">
                  {col.label}
                  {col.unit && <span className="normal-case text-zinc-600"> ({col.unit})</span>}
                </th>
              ))}
              <th className="w-8" />
            </tr>
          </thead>
          <tbody>
            {sets.map((s, i) => (
              <tr key={s.id}>
                <td className="py-1">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-white/[0.06] text-xs font-semibold text-zinc-300">
                    {i + 1}
                  </span>
                </td>
                {SET_FIELDS.map(({ key, step, min, max }) => (
                  <td key={key} className="py-1 pr-2">
                    <input
                      type="number"
                      inputMode="decimal"
                      step={step}
                      min={min}
                      max={max}
                      value={displayNumber(s[key])}
                      onChange={(e) => updateSet(s.id, key, parseNumber(e.target.value))}
                      className={inputClass}
                      aria-label={`Set ${i + 1} ${key}`}
                    />
                  </td>
                ))}
                <td className="py-1 text-right">
                  <button
                    type="button"
                    onClick={() => setSets(sets.filter((x) => x.id !== s.id))}
                    disabled={sets.length <= 1}
                    className={buttonClass.ghost}
                    aria-label={`Remove set ${i + 1}`}
                  >
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" onClick={addSet} disabled={sets.length >= MAX_SETS} className={`${buttonClass.secondary} mt-3`}>
        + Add set
      </button>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Volume" value={formatNumber(f.session_volume_lb, 0, " lb")} hint="Σ weight × reps" />
        <Stat label="Mean RPE" value={formatNumber(f.mean_rpe, 2)} hint="effort, 6–10" />
        <Stat label="Rep drop-off" value={formatNumber(f.fatigue_drop_off, 1, "%")} hint="set 1 → last" />
        <Stat label="Working weight" value={formatNumber(f.load_lb, 0, " lb")} hint="heaviest set" />
      </div>
    </Card>
  );
}
