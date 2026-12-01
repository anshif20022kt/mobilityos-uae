import { Database, Info, ShieldCheck } from "lucide-react";
import type { DataProvenance } from "../types/analytics";

export function DataOriginBanner({ provenance }: { provenance: DataProvenance }) {
  const styles =
    provenance.origin === "live_postgresql"
      ? {
          border: "border-emerald-500/30 bg-emerald-500/5",
          badge: "bg-emerald-500/20 text-emerald-300",
          label: "LIVE POSTGRESQL",
          Icon: Database,
        }
      : provenance.origin === "hybrid"
      ? {
          border: "border-sky-500/30 bg-sky-500/5",
          badge: "bg-sky-500/20 text-sky-300",
          label: "HYBRID (LIVE + DEMO)",
          Icon: ShieldCheck,
        }
      : {
          border: "border-amber-500/30 bg-amber-500/5",
          badge: "bg-amber-500/20 text-amber-300",
          label: "SYNTHETIC UAE DEMO",
          Icon: Info,
        };

  const Icon = styles.Icon;

  return (
    <div className={`bi-enter rounded-xl border ${styles.border} px-4 py-3 text-xs`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-semibold text-slate-100">
          <Icon className="h-4 w-4 text-gold-400 shrink-0" />
          <span>{provenance.title}</span>
        </div>
        <span className={`rounded px-2 py-0.5 text-[10px] font-mono font-semibold ${styles.badge}`}>
          {styles.label}
        </span>
      </div>
      <p className="mt-1.5 text-[11px] text-slate-300 leading-relaxed">{provenance.explanation}</p>
      {provenance.accounting_boundary_note && (
        <div className="mt-2 rounded-lg border border-slate-700/80 bg-navy-950/70 px-3 py-1.5 text-[11px] font-mono text-gold-400">
          ERP System-of-Record Boundary: {provenance.accounting_boundary_note}
        </div>
      )}
    </div>
  );
}
