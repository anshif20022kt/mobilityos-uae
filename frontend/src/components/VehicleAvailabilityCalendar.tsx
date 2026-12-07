import React, { useEffect, useMemo, useRef, useState } from "react";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react";
import { useLanguage } from "../app/LanguageContext";
import type { CalendarDayEntry } from "../types/api";

interface VehicleAvailabilityCalendarProps {
  days: CalendarDayEntry[];
  startDate: string;
  endDate: string;
  isLoading?: boolean;
  staffMode?: boolean;
  onSelectRange: (nextStart: string, nextEnd: string) => void;
}

const WEEKDAYS_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const WEEKDAYS_AR = ["أحد", "إثنين", "ثلاثاء", "أربعاء", "خميس", "جمعة", "سبت"];

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function parseIsoMonth(iso: string): { year: number; month: number } {
  const [y, m] = iso.split("-").map(Number);
  return { year: y || new Date().getFullYear(), month: (m || 1) - 1 };
}

function addMonths(year: number, month: number, delta: number): { year: number; month: number } {
  const dt = new Date(year, month + delta, 1);
  return { year: dt.getFullYear(), month: dt.getMonth() };
}

function isBlockedStatus(status?: CalendarDayEntry["status"]): boolean {
  return status === "rented" || status === "in_workshop" || status === "not_rentable";
}

export const VehicleAvailabilityCalendar: React.FC<VehicleAvailabilityCalendarProps> = ({
  days,
  startDate,
  endDate,
  isLoading = false,
  staffMode = false,
  onSelectRange,
}) => {
  const { t, lang, isRtl } = useLanguage();
  const todayIso = toIsoDate(new Date());

  const dayMap = useMemo(() => {
    const map = new Map<string, CalendarDayEntry>();
    for (const d of days) {
      map.set(d.date, d);
    }
    return map;
  }, [days]);

  const [viewMonth, setViewMonth] = useState<{ year: number; month: number }>(() =>
    parseIsoMonth(startDate || days[0]?.date || todayIso),
  );
  const [pendingStart, setPendingStart] = useState<string | null>(null);
  const [focusedDate, setFocusedDate] = useState<string>(() => startDate || days[0]?.date || todayIso);
  const [rangeError, setRangeError] = useState<string | null>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  useEffect(() => {
    setRangeError(null);
  }, [startDate, endDate]);

  const monthsAvailable = useMemo(() => {
    const uniq = new Set<string>();
    for (const d of days) {
      uniq.add(d.date.slice(0, 7));
    }
    return uniq;
  }, [days]);

  const monthCells = useMemo(() => {
    const first = new Date(viewMonth.year, viewMonth.month, 1);
    const firstDow = first.getDay();
    const daysInMonth = new Date(viewMonth.year, viewMonth.month + 1, 0).getDate();
    const cells: Array<{ date: string; dayNum: number } | null> = [];
    for (let i = 0; i < firstDow; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      const iso = `${viewMonth.year}-${String(viewMonth.month + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      cells.push({ date: iso, dayNum: d });
    }
    return cells;
  }, [viewMonth]);

  const monthLabel = useMemo(() => {
    const dt = new Date(viewMonth.year, viewMonth.month, 1);
    return dt.toLocaleDateString(lang === "ar" ? "ar-AE" : "en-AE", {
      month: "long",
      year: "numeric",
    });
  }, [viewMonth, lang]);

  const handleDayClick = (iso: string) => {
    const entry = dayMap.get(iso);
    if (iso < todayIso || (entry && isBlockedStatus(entry.status))) {
      setRangeError(t("cal.blockedErr"));
      return;
    }

    setRangeError(null);
    setFocusedDate(iso);

    if (!pendingStart) {
      setPendingStart(iso);
      return;
    }

    let nextStart = pendingStart;
    let nextEnd = iso;
    if (nextEnd < nextStart) {
      [nextStart, nextEnd] = [nextEnd, nextStart];
    }
    if (nextStart === nextEnd) {
      setRangeError(t("cal.sameDayErr"));
      setPendingStart(iso);
      return;
    }

    // Verify no day inside [nextStart, nextEnd) is blocked
    const cur = new Date(`${nextStart}T00:00:00`);
    const endDt = new Date(`${nextEnd}T00:00:00`);
    while (cur < endDt) {
      const probe = toIsoDate(cur);
      const st = dayMap.get(probe)?.status;
      if (st && isBlockedStatus(st)) {
        setRangeError(t("cal.blockedRangeErr"));
        setPendingStart(null);
        return;
      }
      cur.setDate(cur.getDate() + 1);
    }

    setPendingStart(null);
    onSelectRange(nextStart, nextEnd);
  };

  const moveFocus = (deltaDays: number) => {
    const dt = new Date(`${focusedDate}T00:00:00`);
    dt.setDate(dt.getDate() + deltaDays);
    const nextIso = toIsoDate(dt);
    setFocusedDate(nextIso);
    if (dt.getMonth() !== viewMonth.month || dt.getFullYear() !== viewMonth.year) {
      setViewMonth({ year: dt.getFullYear(), month: dt.getMonth() });
    }
    window.setTimeout(() => {
      buttonRefs.current[nextIso]?.focus();
    }, 0);
  };

  const handleCellKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, iso: string) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      moveFocus(isRtl ? -1 : 1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      moveFocus(isRtl ? 1 : -1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      moveFocus(-7);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      moveFocus(7);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      handleDayClick(iso);
    }
  };

  const getCellStyle = (iso: string, entry?: CalendarDayEntry) => {
    const isSelectedStart = (pendingStart ?? startDate) === iso;
    const isSelectedEnd = !pendingStart && endDate === iso;
    const isInRange = !pendingStart && startDate && endDate && iso > startDate && iso < endDate;

    if (isSelectedStart || isSelectedEnd) {
      return "bg-gold-500 text-navy-950 font-bold border-gold-300";
    }
    if (isInRange && (!entry || entry.status === "available")) {
      return "bg-gold-500/25 text-gold-200 border-gold-500/50";
    }
    if (iso < todayIso) {
      return "bg-slate-900/50 text-slate-600 border-slate-800/60 cursor-not-allowed";
    }
    if (!entry) {
      return "bg-slate-900/60 text-slate-400 border-slate-800 hover:border-slate-600";
    }
    if (entry.status === "available") {
      return "bg-emerald-500/15 text-emerald-200 border-emerald-500/35 hover:bg-emerald-500/30";
    }
    if (entry.status === "rented") {
      return "bg-amber-500/20 text-amber-200 border-amber-500/45 cursor-not-allowed";
    }
    if (entry.status === "in_workshop") {
      return "bg-sky-500/20 text-sky-200 border-sky-500/45 cursor-not-allowed";
    }
    return "bg-rose-500/20 text-rose-200 border-rose-500/45 cursor-not-allowed";
  };

  const weekdays = lang === "ar" ? WEEKDAYS_AR : WEEKDAYS_EN;

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="rounded-xl border border-slate-800 bg-navy-950/70 p-3.5 space-y-3">
      {/* Header & Month Navigation */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
          <CalendarIcon className="h-3.5 w-3.5 text-gold-400" />
          <span>{t("rentals.avail.calendar90")}</span>
        </div>

        <div className="flex items-center gap-1.5" dir="ltr">
          <button
            type="button"
            onClick={() => setViewMonth((m) => addMonths(m.year, m.month, -1))}
            aria-label={t("cal.prevMonth")}
            className="rounded-lg border border-slate-700 bg-navy-900 p-1 text-slate-300 hover:border-gold-500/50 hover:text-white focus:outline-none focus:ring-1 focus:ring-gold-500"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="min-w-[118px] text-center text-xs font-semibold text-slate-200">{monthLabel}</span>
          <button
            type="button"
            onClick={() => setViewMonth((m) => addMonths(m.year, m.month, 1))}
            aria-label={t("cal.nextMonth")}
            className="rounded-lg border border-slate-700 bg-navy-900 p-1 text-slate-300 hover:border-gold-500/50 hover:text-white focus:outline-none focus:ring-1 focus:ring-gold-500"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewMonth(parseIsoMonth(todayIso))}
            className="ms-1 rounded-lg border border-slate-700 bg-navy-900 px-2 py-0.5 text-[10px] font-medium text-gold-300 hover:border-gold-500/50"
          >
            {t("cal.today")}
          </button>
        </div>
      </div>

      {/* Legend */}
      <div className="flex flex-wrap items-center gap-2.5 text-[10px] text-slate-300">
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/70 border border-emerald-400/50" />
          {t("rentals.avail.calLegendAvail")}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-amber-500/70 border border-amber-400/50" />
          {t("rentals.avail.calLegendRented")}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-sky-500/70 border border-sky-400/50" />
          {t("rentals.avail.calLegendWorkshop")}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-rose-500/70 border border-rose-400/50" />
          {t("cal.legendBlocked")}
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-sm bg-gold-500 border border-gold-300" />
          {t("cal.legendSelected")}
        </span>
      </div>

      {/* Range status hint / error */}
      <div className="text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-2">
        <span>
          {pendingStart
            ? t("cal.pickEndHint", { date: pendingStart })
            : t("cal.pickStartHint")}
        </span>
        {!monthsAvailable.has(`${viewMonth.year}-${String(viewMonth.month + 1).padStart(2, "0")}`) && days.length > 0 && (
          <span className="text-[10px] text-slate-500">{t("cal.outsideWindow")}</span>
        )}
      </div>

      {rangeError && (
        <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
          {rangeError}
        </div>
      )}

      {isLoading ? (
        <div className="h-44 animate-pulse rounded-lg bg-slate-800/70" />
      ) : (
        <div role="grid" aria-label="90-day availability calendar grid" className="space-y-1">
          <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-medium text-slate-400 pb-1">
            {weekdays.map((wd) => (
              <div key={wd}>{wd}</div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {monthCells.map((cell, idx) => {
              if (!cell) {
                return <div key={`empty-${idx}`} className="h-9" />;
              }
              const entry = dayMap.get(cell.date);
              const isToday = cell.date === todayIso;
              const blocked = cell.date < todayIso || (entry ? isBlockedStatus(entry.status) : false);
              const staffDetail =
                staffMode && entry?.contract_number
                  ? ` • ${entry.contract_number}${entry.renter_name ? ` (${entry.renter_name})` : ""}`
                  : "";
              const reasonDetail =
                entry?.status === "rented"
                  ? staffMode
                    ? `${entry.reason ?? t("rentals.avail.calLegendRented")}${staffDetail}`
                    : t("rentals.avail.calLegendRented")
                  : entry?.reason ?? (entry?.status === "available" ? t("rentals.avail.calLegendAvail") : "");
              const tooltipText = reasonDetail ? `${cell.date}: ${reasonDetail}` : cell.date;

              return (
                <button
                  key={cell.date}
                  ref={(el) => {
                    buttonRefs.current[cell.date] = el;
                  }}
                  type="button"
                  disabled={blocked}
                  aria-disabled={blocked}
                  tabIndex={cell.date === focusedDate || (!monthCells.some((c) => c?.date === focusedDate) && cell.dayNum === 1) ? 0 : -1}
                  title={tooltipText}
                  aria-label={tooltipText}
                  onClick={() => handleDayClick(cell.date)}
                  onKeyDown={(e) => handleCellKeyDown(e, cell.date)}
                  className={`relative h-9 rounded-lg border text-[11px] font-mono transition-colors flex flex-col items-center justify-center focus:outline-none focus:ring-2 focus:ring-gold-400 ${getCellStyle(
                    cell.date,
                    entry,
                  )} ${isToday ? "ring-2 ring-sky-400" : ""}`}
                >
                  <bdi dir="ltr">{cell.dayNum}</bdi>
                  {isToday && (
                    <span className="absolute bottom-0.5 h-1 w-1 rounded-full bg-sky-400" aria-hidden="true" />
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
