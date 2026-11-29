"use client";

import { useEffect, useState } from "react";
import type { HealthResponse } from "../../lib/types";

function Chip({ label, ok }: { label: string; ok: boolean | null }) {
  const tone = ok === null ? "bg-zinc-500" : ok ? "bg-emerald-400" : "bg-rose-400";
  return (
    <span className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.04] px-3 py-1 text-xs text-zinc-300">
      <span className={`h-2 w-2 rounded-full ${tone} ${ok ? "shadow-[0_0_8px] shadow-emerald-400/70" : ""}`} />
      {label}
    </span>
  );
}

// Polls /api/health so the demo shows at a glance whether both back-end services are up.
export default function StatusBar() {
  const [health, setHealth] = useState<HealthResponse | null>(null);
  useEffect(() => {
    let alive = true;
    const check = () =>
      fetch("/api/health", { cache: "no-store" })
        .then((r) => r.json() as Promise<HealthResponse>)
        .then((h) => alive && setHealth(h))
        .catch(() => alive && setHealth({ inference: false, database: false }));
    check();
    const timer = setInterval(check, 10_000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, []);
  return (
    <div className="flex flex-wrap gap-2">
      <Chip label="Inference service" ok={health ? health.inference : null} />
      <Chip label="PostgreSQL" ok={health ? health.database : null} />
    </div>
  );
}
