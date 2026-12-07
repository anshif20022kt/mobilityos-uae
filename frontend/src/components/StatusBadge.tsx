import { AlertTriangle } from "lucide-react";
import { useLanguage } from "../app/LanguageContext";

const GREEN_STATUSES = new Set([
  "verified",
  "active",
  "paid",
  "completed",
  "succeeded",
  "ready",
  "approved",
  "available",
  "reserved",
  "on_time",
  "returned",
  "pass",
  "matched",
  "ok",
  "valid",
]);

const BLUE_AMBER_STATUSES = new Set([
  "uploaded",
  "open",
  "submitted",
  "under_review",
  "in_progress",
  "pending",
  "pending_approval",
  "rented",
  "leased",
  "partial",
  "queued",
  "retrying",
]);

const RED_STATUSES = new Set([
  "flagged",
  "overdue",
  "failed",
  "rejected",
  "declined",
  "expired",
  "critical",
  "maintenance",
  "escalated",
  "suspended",
  "error",
]);

export function StatusBadge({
  status,
  label,
  className = "",
}: {
  status: string | null | undefined;
  label?: string;
  className?: string;
}) {
  const { t } = useLanguage();
  const normalized = (status ?? "unknown").toLowerCase().trim();
  let palette = "border-slate-700 bg-slate-800/80 text-slate-300";
  let dot = "bg-slate-400";

  if (GREEN_STATUSES.has(normalized)) {
    palette = "border-emerald-500/40 bg-emerald-500/10 text-emerald-300";
    dot = "bg-emerald-400";
  } else if (BLUE_AMBER_STATUSES.has(normalized)) {
    if (
      normalized === "pending" ||
      normalized === "pending_approval" ||
      normalized === "partial" ||
      normalized === "under_review" ||
      normalized === "due_today"
    ) {
      palette = "border-amber-500/40 bg-amber-500/10 text-amber-300";
      dot = "bg-amber-400";
    } else {
      palette = "border-sky-500/40 bg-sky-500/10 text-sky-300";
      dot = "bg-sky-400";
    }
  } else if (RED_STATUSES.has(normalized)) {
    palette = "border-rose-500/40 bg-rose-500/10 text-rose-300";
    dot = "bg-rose-400";
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${palette} ${className}`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dot}`} />
      {label ?? t(`status.${normalized}`, normalized.replace(/_/g, " "))}
    </span>
  );
}

export function DataQualityBadge({
  reason,
}: {
  reason: string | null;
}) {
  const { t } = useLanguage();
  if (!reason) return null;
  return (
    <span
      title={reason}
      className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-200"
    >
      <AlertTriangle className="h-3 w-3 text-amber-400" />
      {t("status.testData")}
    </span>
  );
}
