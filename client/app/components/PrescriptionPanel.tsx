"use client";

import { useRecoilValue } from "recoil";
import type { PredictResponse } from "../../lib/types";
import { daysUntilNextState, duplicateDateState, kgToLb, validationErrorsState } from "../state";
import { CLASS_SHORT, CLASS_STYLES, Card, Spinner, buttonClass } from "./ui";

interface Props {
  result: PredictResponse | null;
  error: string | null;
  loading: boolean;
  saving: boolean;
  onRun: () => void;
  onSave: () => void;
}

export default function PrescriptionPanel({ result, error, loading, saving, onRun, onSave }: Props) {
  const validationErrors = useRecoilValue(validationErrorsState);
  const duplicate = useRecoilValue(duplicateDateState);
  const daysUntilNext = useRecoilValue(daysUntilNextState);
  const style = result ? CLASS_STYLES[result.volume_class_id] : null;

  return (
    <Card title="Next-session prescription" subtitle="MLP function approximator + MLP classifier">
      {validationErrors.length > 0 && (
        <ul className="mb-4 space-y-1 rounded-lg border border-amber-400/20 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
          {validationErrors.map((msg) => (
            <li key={msg}>• {msg}</li>
          ))}
        </ul>
      )}

      <button type="button" onClick={onRun} disabled={loading || validationErrors.length > 0} className={`${buttonClass.primary} w-full`}>
        {loading && <Spinner />}
        {loading ? "Running inference…" : "Run inference"}
      </button>

      {error && <p className="mt-4 rounded-lg border border-rose-400/20 bg-rose-400/10 px-3 py-2 text-xs text-rose-200">{error}</p>}

      {result && style ? (
        <div className="mt-5 space-y-5">
          <div className="rounded-2xl border border-white/[0.08] bg-gradient-to-br from-emerald-400/[0.08] to-transparent p-5">
            <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">Prescribed load</p>
            <p className="mt-1 flex items-baseline gap-2">
              <span className="text-5xl font-bold tabular-nums tracking-tight text-zinc-50">
                {kgToLb(result.prescribed_load_kg).toFixed(1)}
              </span>
              <span className="text-lg font-medium text-zinc-400">lb</span>
            </p>
            <p className="mt-1 text-xs text-zinc-400">
              Top set of 5 reps @ RPE 8, in {daysUntilNext} day{daysUntilNext === 1 ? "" : "s"}
            </p>
          </div>

          <div>
            <div className="mb-3 flex items-center justify-between">
              <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-400">Session score</p>
              <span className={`rounded-full px-3 py-1 text-xs font-semibold ring-1 ${style.bg} ${style.text} ${style.ring}`}>
                {result.volume_class_label}
              </span>
            </div>
            <div className="space-y-2">
              {result.class_probabilities.map((p) => (
                <div key={p.volume_class_id} className="grid grid-cols-[7.5rem_1fr_3rem] items-center gap-3 text-xs">
                  <span className="text-zinc-400">{CLASS_SHORT[p.volume_class_id]}</span>
                  <span className="h-2 overflow-hidden rounded-full bg-white/[0.06]">
                    <span
                      className={`block h-full rounded-full ${CLASS_STYLES[p.volume_class_id].bar} transition-all duration-500`}
                      style={{ width: `${Math.max(p.probability * 100, 1)}%` }}
                    />
                  </span>
                  <span className="text-right tabular-nums text-zinc-300">{(p.probability * 100).toFixed(0)}%</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] pt-4">
            <span className="text-[11px] text-zinc-500">Inference {result.inference_time_ms.toFixed(1)} ms</span>
            <button type="button" onClick={onSave} disabled={saving || duplicate} className={buttonClass.secondary}>
              {saving && <Spinner />}
              Save session &amp; plan next
            </button>
          </div>
        </div>
      ) : (
        !error && (
          <p className="mt-5 rounded-xl border border-dashed border-white/10 px-4 py-6 text-center text-xs text-zinc-500">
            Log today&apos;s sets, then run inference to get next session&apos;s load and a score for today.
          </p>
        )
      )}
    </Card>
  );
}
