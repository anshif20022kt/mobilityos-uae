import { useCallback, useEffect, useState } from "react";
import { Download, FileSearch, RefreshCw } from "lucide-react";
import { useLanguage } from "../app/LanguageContext";

export function usePageAutoRefresh(
  onRefresh: () => Promise<unknown> | void,
  intervalMs = 45000,
) {
  const [lastUpdated, setLastUpdated] = useState<Date>(() => new Date());
  const [isRefreshing, setIsRefreshing] = useState(false);

  const triggerRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await onRefresh();
      setLastUpdated(new Date());
    } finally {
      setIsRefreshing(false);
    }
  }, [onRefresh]);

  useEffect(() => {
    const id = window.setInterval(() => {
      if (!document.hidden) {
        void triggerRefresh();
      }
    }, intervalMs);
    const onVisChange = () => {
      if (!document.hidden) {
        void triggerRefresh();
      }
    };
    document.addEventListener("visibilitychange", onVisChange);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisChange);
    };
  }, [intervalMs, triggerRefresh]);

  return { lastUpdated, isRefreshing, triggerRefresh };
}

export function RefreshStatusBar({
  lastUpdated,
  isRefreshing,
  onRefresh,
  intervalSeconds = 45,
}: {
  lastUpdated: Date;
  isRefreshing: boolean;
  onRefresh: () => void;
  intervalSeconds?: number;
}) {
  const { t } = useLanguage();
  return (
    <div className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-navy-900/90 px-2.5 py-1.5 text-[11px] text-slate-400">
      <span>
        {t("refresh.updated")}{" "}
        <bdi dir="ltr">
          {lastUpdated.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
        </bdi>
      </span>
      <span className="hidden sm:inline text-slate-600">•</span>
      <span className="hidden sm:inline">{t("refresh.auto", { seconds: intervalSeconds })}</span>
      <button
        type="button"
        onClick={onRefresh}
        disabled={isRefreshing}
        aria-label={t("refresh.button")}
        className="inline-flex items-center gap-1 rounded border border-slate-700 bg-navy-950 px-2 py-0.5 text-slate-200 hover:bg-slate-800 disabled:opacity-50"
      >
        <RefreshCw className={`h-3 w-3 ${isRefreshing ? "animate-spin text-sky-400" : ""}`} />
        {t("refresh.button")}
      </button>
    </div>
  );
}

export function TableSkeleton({ rows = 5, cols = 5 }: { rows?: number; cols?: number }) {
  return (
    <div className="space-y-2 animate-pulse" aria-label="Loading records">
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div key={rIdx} className="grid gap-3 rounded-lg border border-slate-800/80 bg-navy-950/60 p-3" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: cols }).map((__, cIdx) => (
            <div key={cIdx} className="h-3.5 rounded bg-slate-800/80" />
          ))}
        </div>
      ))}
    </div>
  );
}

export function EmptyStateCard({
  title,
  description,
  guide,
  actionLabel,
  onAction,
}: {
  title: string;
  description: string;
  guide?: string[];
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-xl border border-dashed border-slate-700 bg-navy-950/50 p-6 text-center">
      <FileSearch className="mx-auto h-8 w-8 text-slate-500" />
      <h3 className="mt-2 text-sm font-semibold text-white">{title}</h3>
      <p className="mt-1 text-xs text-slate-400 max-w-md mx-auto">{description}</p>
      {guide && guide.length > 0 && (
        <ul className="mt-3 text-start max-w-md mx-auto space-y-1 text-xs text-slate-400 list-disc list-inside">
          {guide.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      )}
      {actionLabel && onAction && (
        <button
          type="button"
          onClick={onAction}
          className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
        >
          {actionLabel}
        </button>
      )}
    </div>
  );
}

export function ExportCsvButton({
  onClick,
  disabled = false,
  label,
}: {
  onClick: () => void;
  disabled?: boolean;
  label?: string;
}) {
  const { t } = useLanguage();
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-navy-950 px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-40"
    >
      <Download className="h-3.5 w-3.5" />
      {label ?? t("export.csv")}
    </button>
  );
}
