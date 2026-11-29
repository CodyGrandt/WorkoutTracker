"use client";

import { useRecoilValue } from "recoil";
import { formatShortDate } from "../../lib/dates";
import type { SavedSession } from "../../lib/types";
import { HISTORY_LEN, MAX_HISTORY_DAYS, historyState, kgToLb, sessionsState } from "../state";
import { formatNumber } from "./inputs";
import { CLASS_STYLES, Card, buttonClass } from "./ui";

// Volume bars (coloured by the classifier's score when the session was scored) with a mean-RPE line.
function TrainingChart({ sessions, highlighted }: { sessions: SavedSession[]; highlighted: Set<number> }) {
  if (sessions.length === 0) return <p className="py-8 text-center text-xs text-zinc-500">No saved sessions yet.</p>;
  const W = 520, H = 170, PAD_L = 8, PAD_R = 8, PAD_T = 12, PAD_B = 22;
  const maxVol = Math.max(...sessions.map((s) => kgToLb(s.sessionVolumeKg))) * 1.1;
  const slot = (W - PAD_L - PAD_R) / sessions.length;
  const barW = Math.min(22, slot * 0.62);
  const x = (i: number) => PAD_L + slot * i + slot / 2;
  const yVol = (lb: number) => H - PAD_B - (lb / maxVol) * (H - PAD_T - PAD_B);
  const yRpe = (rpe: number) => H - PAD_B - ((rpe - 5) / 5) * (H - PAD_T - PAD_B);
  const rpePath = sessions.map((s, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${yRpe(s.meanRpe).toFixed(1)}`).join(" ");

  return (
    <div className="overflow-x-auto">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[360px]" role="img" aria-label="Session volume and mean RPE over the last 30 days">
        {[0.25, 0.5, 0.75].map((t) => (
          <line key={t} x1={PAD_L} x2={W - PAD_R} y1={PAD_T + t * (H - PAD_T - PAD_B)} y2={PAD_T + t * (H - PAD_T - PAD_B)} stroke="rgba(255,255,255,0.05)" />
        ))}
        {sessions.map((s, i) => {
          const lb = kgToLb(s.sessionVolumeKg);
          const fill = s.volumeClassId !== null ? CLASS_STYLES[s.volumeClassId].dot : "#52525b";
          return (
            <g key={s.id}>
              <rect
                x={x(i) - barW / 2}
                y={yVol(lb)}
                width={barW}
                height={H - PAD_B - yVol(lb)}
                rx={4}
                fill={fill}
                opacity={highlighted.has(s.id) ? 1 : 0.45}
              >
                <title>{`${formatShortDate(s.date)}: ${Math.round(lb).toLocaleString("en-US")} lb, RPE ${s.meanRpe.toFixed(1)}`}</title>
              </rect>
              {(i % 2 === 0 || sessions.length <= 8) && (
                <text x={x(i)} y={H - 6} textAnchor="middle" className="fill-zinc-500 text-[9px]">
                  {formatShortDate(s.date)}
                </text>
              )}
            </g>
          );
        })}
        <path d={rpePath} fill="none" stroke="#e4e4e7" strokeWidth={1.5} strokeOpacity={0.7} />
        {sessions.map((s, i) => (
          <circle key={s.id} cx={x(i)} cy={yRpe(s.meanRpe)} r={2.5} fill="#e4e4e7" />
        ))}
      </svg>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-500">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-zinc-600" />Volume (unscored)</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-emerald-400" />Optimal</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-amber-400" />Under</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm bg-rose-400" />Excessive</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-3 bg-zinc-200" />Mean RPE (5–10)</span>
      </div>
    </div>
  );
}

export default function HistoryPanel({ onDelete }: { onDelete: (id: number) => void }) {
  const sessions = useRecoilValue(sessionsState);
  const history = useRecoilValue(historyState);
  const inModel = new Set(history.map((h) => h.session.id));
  const latest = sessions[sessions.length - 1];

  return (
    <Card
      title="Training history"
      subtitle={`Stored in PostgreSQL · last 30 days · highlighted sessions feed the model`}
    >
      <TrainingChart sessions={sessions} highlighted={inModel} />

      <div className="mt-5">
        <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
          Model inputs: last {HISTORY_LEN} sessions within {MAX_HISTORY_DAYS} days
        </p>
        {history.length === 0 ? (
          <p className="rounded-lg border border-dashed border-white/10 px-3 py-3 text-xs text-zinc-500">
            No sessions in the 14 days before this date, so the model treats this as a fresh start.
          </p>
        ) : (
          <ul className="divide-y divide-white/[0.05] rounded-xl border border-white/[0.06]">
            {history.map(({ session, daysAgo }) => (
              <li key={session.id} className="flex items-center gap-3 px-3 py-2 text-xs">
                <span className="w-16 font-medium text-zinc-200">{daysAgo} day{daysAgo === 1 ? "" : "s"} ago</span>
                <span className="w-14 text-zinc-500">{formatShortDate(session.date)}</span>
                <span className="flex-1 tabular-nums text-zinc-300">{formatNumber(kgToLb(session.sessionVolumeKg), 0, " lb")}</span>
                <span className="tabular-nums text-zinc-400">RPE {session.meanRpe.toFixed(1)}</span>
                {session.id === latest?.id && (
                  <button type="button" onClick={() => onDelete(session.id)} className={buttonClass.ghost} aria-label="Delete most recent session">
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  );
}
