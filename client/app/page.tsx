"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRecoilState, useRecoilValue, useSetRecoilState } from "recoil";
import { addDays, daysBetween, todayIso } from "../lib/dates";
import type { NewSessionRequest, PredictResponse, Profile, SavedSession } from "../lib/types";
import { describeError, isAppStateResponse, isPredictResponse, isProfile } from "../lib/validate";
import HistoryPanel from "./components/HistoryPanel";
import PrescriptionPanel from "./components/PrescriptionPanel";
import ProfileCard from "./components/ProfileCard";
import SessionCard from "./components/SessionCard";
import StatusBar from "./components/StatusBar";
import {
  daysUntilNextState,
  kgToLb,
  lbToKg,
  payloadState,
  profileState,
  sessionDateState,
  sessionsState,
  setsState,
  validationErrorsState,
} from "./state";

const roundTo = (x: number, step: number) => Math.round(x / step) * step;

// Where the next session lands: today if the last logged session is in the past, otherwise the planned date.
function defaultSessionDate(sessions: SavedSession[]): string {
  const last = sessions[sessions.length - 1];
  if (!last) return todayIso();
  const today = todayIso();
  return daysBetween(last.date, today) >= 1 ? today : addDays(last.date, last.daysUntilNext);
}

export default function Home() {
  const payload = useRecoilValue(payloadState);
  const validationErrors = useRecoilValue(validationErrorsState);
  const [profile, setProfile] = useRecoilState(profileState);
  const [sessions, setSessions] = useRecoilState(sessionsState);
  const [sessionDate, setSessionDate] = useRecoilState(sessionDateState);
  const daysUntilNext = useRecoilValue(daysUntilNextState);
  const sets = useRecoilValue(setsState);
  const setSets = useSetRecoilState(setsState);

  const [loaded, setLoaded] = useState(false);
  const [dbError, setDbError] = useState<string | null>(null);
  const [result, setResult] = useState<PredictResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Load profile + history from PostgreSQL once.
  useEffect(() => {
    fetch("/api/state", { cache: "no-store" })
      .then(async (res) => {
        const body: unknown = await res.json().catch(() => null);
        if (!res.ok || !isAppStateResponse(body)) throw new Error(describeError(res.status, body));
        setProfile({
          bodyweight_lb: Math.round(kgToLb(body.profile.bodyweightKg)),
          age: body.profile.age,
          sex_binary: body.profile.sexBinary,
          bench_1rm_lb: roundTo(kgToLb(body.profile.bench1rmKg), 5),
        });
        setSessions(body.sessions);
        setSessionDate(defaultSessionDate(body.sessions));
        const last = body.sessions[body.sessions.length - 1];
        if (last) setSets(last.sets.map((s, i) => ({ id: i + 1, weightLb: roundTo(kgToLb(s.weightKg), 2.5), reps: s.reps, rpe: s.rpe })));
      })
      .catch((err: unknown) => setDbError(err instanceof Error ? err.message : "Could not load saved data."))
      .finally(() => setLoaded(true));
  }, [setProfile, setSessions, setSessionDate, setSets]);

  // Persist profile edits (debounced) once the initial load is done.
  const firstProfile = useRef(true);
  useEffect(() => {
    if (!loaded || dbError) return;
    if (firstProfile.current) {
      firstProfile.current = false;
      return;
    }
    const body: Profile = {
      bodyweightKg: lbToKg(profile.bodyweight_lb),
      age: profile.age,
      sexBinary: profile.sex_binary,
      bench1rmKg: lbToKg(profile.bench_1rm_lb),
    };
    if (!isProfile(body)) return;
    const timer = setTimeout(() => {
      void fetch("/api/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    }, 600);
    return () => clearTimeout(timer);
  }, [profile, loaded, dbError]);

  // Any input change invalidates the previous prescription.
  useEffect(() => {
    setResult(null);
    setError(null);
  }, [payload]);

  const runInference = useCallback(async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/predict", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const body: unknown = await res.json().catch(() => null);
      if (!res.ok) throw new Error(describeError(res.status, body));
      if (!isPredictResponse(body)) throw new Error("Unexpected response from the inference service.");
      setResult(body);
    } catch (err) {
      setResult(null);
      setError(err instanceof Error ? err.message : "Request failed.");
    } finally {
      setLoading(false);
    }
  }, [payload]);

  // Save today's session with its prescription, then move to the planned next session.
  const saveSession = useCallback(async () => {
    if (!result || validationErrors.length > 0) return;
    setSaving(true);
    setError(null);
    const body: NewSessionRequest = {
      date: sessionDate,
      daysUntilNext,
      sets: sets.map((s) => ({ weightKg: lbToKg(s.weightLb), reps: s.reps, rpe: s.rpe })),
      prescribedLoadKg: result.prescribed_load_kg,
      volumeClassId: result.volume_class_id,
    };
    try {
      const res = await fetch("/api/sessions", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const saved: unknown = await res.json().catch(() => null);
      if (!res.ok) throw new Error(describeError(res.status, saved));
      setSessions((prev) => [...prev, saved as SavedSession].sort((a, b) => a.date.localeCompare(b.date)));
      setSessionDate(addDays(sessionDate, daysUntilNext));
      setNotice(`Saved. Now logging the session planned for ${daysUntilNext} day${daysUntilNext === 1 ? "" : "s"} later.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save the session.");
    } finally {
      setSaving(false);
    }
  }, [result, validationErrors, sessionDate, daysUntilNext, sets, setSessions, setSessionDate]);

  const deleteSession = useCallback(
    async (id: number) => {
      const res = await fetch(`/api/sessions/${id}`, { method: "DELETE" });
      if (!res.ok) return setError("Could not delete the session.");
      const removed = sessions.find((s) => s.id === id);
      setSessions((prev) => prev.filter((s) => s.id !== id));
      if (removed) setSessionDate(removed.date);
      setNotice("Removed the most recent session.");
    },
    [sessions, setSessions, setSessionDate],
  );

  return (
    <div className="mx-auto max-w-7xl px-4 pb-16 pt-8 sm:px-6 lg:px-8">
      <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-400/10 ring-1 ring-emerald-400/30">
            <svg viewBox="0 0 24 24" className="h-6 w-6 text-emerald-300" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden>
              <path d="M6.5 6.5v11M17.5 6.5v11M3 9.5v5M21 9.5v5M6.5 12h11" strokeLinecap="round" />
            </svg>
          </div>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-zinc-50 sm:text-2xl">Strength &amp; Volume Optimization Engine</h1>
            <p className="text-sm text-zinc-400">
              An MLP function approximator maps your current state and training history to next session&apos;s bench load.
            </p>
          </div>
        </div>
        <StatusBar />
      </header>

      {dbError && (
        <p className="mb-6 rounded-xl border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">
          {dbError} Inference still works, but without saved history.
        </p>
      )}
      {notice && (
        <p className="mb-6 rounded-xl border border-emerald-400/20 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-200">{notice}</p>
      )}

      {/* Mobile order: profile, session, prescription, history. Desktop: prescription pinned in the right column. */}
      <div className={`grid grid-cols-1 gap-6 lg:grid-cols-12 ${loaded ? "" : "animate-pulse opacity-60"}`}>
        <div className="space-y-6 lg:col-span-7">
          <ProfileCard />
          <SessionCard />
        </div>
        <div className="lg:col-span-5 lg:row-span-2">
          <div className="lg:sticky lg:top-6">
            <PrescriptionPanel
              result={result}
              error={error}
              loading={loading}
              saving={saving}
              onRun={runInference}
              onSave={saveSession}
            />
          </div>
        </div>
        <div className="lg:col-span-7">
          <HistoryPanel onDelete={deleteSession} />
        </div>
      </div>
    </div>
  );
}
