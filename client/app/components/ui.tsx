import type { ReactNode } from "react";

// Shared visual primitives. Class colours: 0 Under-Stimulated (amber), 1 Optimal (emerald), 2 Excessive (rose).
export const CLASS_STYLES: Record<number, { text: string; bg: string; bar: string; ring: string; dot: string }> = {
  0: { text: "text-amber-300", bg: "bg-amber-400/10", bar: "bg-amber-400", ring: "ring-amber-400/30", dot: "#fbbf24" },
  1: { text: "text-emerald-300", bg: "bg-emerald-400/10", bar: "bg-emerald-400", ring: "ring-emerald-400/30", dot: "#34d399" },
  2: { text: "text-rose-300", bg: "bg-rose-400/10", bar: "bg-rose-400", ring: "ring-rose-400/30", dot: "#fb7185" },
};
export const CLASS_SHORT = ["Under-stimulated", "Optimal", "Excessive fatigue"];

export function Card({ title, subtitle, action, children, className = "" }: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`rounded-2xl border border-white/[0.08] bg-white/[0.03] p-5 shadow-xl shadow-black/20 ${className}`}>
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-zinc-100">{title}</h2>
          {subtitle && <p className="mt-0.5 text-xs text-zinc-400">{subtitle}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export const inputClass =
  "w-full rounded-lg border border-white/10 bg-zinc-900/80 px-3 py-2 text-sm tabular-nums text-zinc-100 outline-none transition " +
  "placeholder:text-zinc-500 hover:border-white/20 focus:border-emerald-400/60 focus:ring-2 focus:ring-emerald-400/20";

export function Field({ label, unit, children }: { label: string; unit?: string; children: ReactNode }) {
  return (
    <label className="block text-xs font-medium text-zinc-400">
      <span className="mb-1.5 flex items-baseline gap-1">
        {label}
        {unit && <span className="text-zinc-500">({unit})</span>}
      </span>
      {children}
    </label>
  );
}

export function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-xl border border-white/[0.06] bg-zinc-900/60 px-4 py-3">
      <p className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">{label}</p>
      <p className="mt-1 text-xl font-semibold tabular-nums text-zinc-100">{value}</p>
      {hint && <p className="mt-0.5 text-[11px] text-zinc-500">{hint}</p>}
    </div>
  );
}

export const buttonClass = {
  primary:
    "inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-sm font-semibold text-emerald-950 " +
    "shadow-lg shadow-emerald-500/20 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none",
  secondary:
    "inline-flex items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-sm font-medium " +
    "text-zinc-200 transition hover:border-white/20 hover:bg-white/[0.08] disabled:cursor-not-allowed disabled:opacity-40",
  ghost: "rounded-lg px-2 py-1 text-zinc-500 transition hover:bg-white/[0.06] hover:text-rose-300 disabled:opacity-30",
};

export function Spinner() {
  return <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden />;
}
