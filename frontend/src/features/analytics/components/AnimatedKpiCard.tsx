import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { useAnimatedNumber } from "../hooks/useAnimatedNumber";
import type { KpiMetric } from "../types/analytics";

export function AnimatedKpiCard({ kpi, delayMs = 0 }: { kpi: KpiMetric; delayMs?: number }) {
  const animated = useAnimatedNumber(kpi.value, 650);

  const formattedAnimated = (() => {
    if (kpi.unit === "AED") {
      return `AED ${Math.round(animated).toLocaleString("en-AE")}`;
    }
    if (kpi.unit === "%") {
      return `${animated.toFixed(1)}%`;
    }
    if (kpi.unit === "branches") {
      return `${Math.round(animated)} Active`;
    }
    if (kpi.unit === "events") {
      return `${Math.round(animated)} Events`;
    }
    if (kpi.unit === "vehicles") {
      return `${Math.round(animated)} Units`;
    }
    if (kpi.unit === "leads") {
      return `${Math.round(animated)} Leads`;
    }
    return kpi.formatted_value;
  })();

  const isLive = kpi.data_origin === "live_postgresql";

  return (
    <div
      style={{ animationDelay: `${delayMs}ms` }}
      className="bi-enter bi-card-hover rounded-xl border border-slate-800/90 bg-navy-900/90 p-5"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-400 truncate">{kpi.label}</span>
        <span
          className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-mono uppercase tracking-wide ${
            isLive
              ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
              : "bg-amber-500/10 text-amber-300 border border-amber-500/25"
          }`}
        >
          {isLive ? "Live DB" : "Demo"}
        </span>
      </div>

      <div className="mt-3 text-xl font-bold text-white tracking-tight tabular-nums">
        {formattedAnimated}
      </div>

      <div className="mt-2 flex items-center gap-1.5 text-[11px]">
        {kpi.delta_pct !== null ? (
          <>
            {kpi.trend_direction === "up" ? (
              <span className="inline-flex items-center gap-0.5 text-emerald-400 font-medium">
                <ArrowUpRight className="h-3.5 w-3.5" />+{Math.abs(kpi.delta_pct).toFixed(1)}%
              </span>
            ) : kpi.trend_direction === "down" ? (
              <span className="inline-flex items-center gap-0.5 text-rose-400 font-medium">
                <ArrowDownRight className="h-3.5 w-3.5" />-{Math.abs(kpi.delta_pct).toFixed(1)}%
              </span>
            ) : (
              <span className="inline-flex items-center gap-0.5 text-slate-400">
                <Minus className="h-3.5 w-3.5" />0.0%
              </span>
            )}
            <span className="text-slate-500">vs prior window</span>
          </>
        ) : (
          <span className="text-slate-500">Tenant-scoped observation</span>
        )}
      </div>
    </div>
  );
}
