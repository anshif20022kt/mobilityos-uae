import React, { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  Clock,
  Copy,
  ExternalLink,
  LayoutGrid,
  List,
  Lock,
  MessageSquarePlus,
  RotateCcw,
  Send,
  X,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useLanguage } from "../../app/LanguageContext";
import { ExportCsvButton, RefreshStatusBar, usePageAutoRefresh } from "../../components/DataTableUtils";
import { StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/ToastContext";
import { VehicleIllustration } from "../../components/VehicleIllustration";
import { ApiError, apiRequest } from "../../lib/api";
import { downloadCsv } from "../../lib/validation";
import type { Branch, RentalTrackerItem, RentalTrackerResponse } from "../../types/api";

interface RentalTrackerTabProps {
  tenant: { accessToken: string | null; companyId: string | null; branchId: string | null };
  branches: Branch[];
  canManage: boolean;
}

export const RentalTrackerTab: React.FC<RentalTrackerTabProps> = ({
  tenant,
  branches,
  canManage,
}) => {
  const { t, isRtl } = useLanguage();
  const { showToast } = useToast();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [statusFilter, setStatusFilter] = useState<string>(() => searchParams.get("status") ?? "");
  const [branchFilter, setBranchFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [searchText, setSearchText] = useState("");
  const [viewMode, setViewMode] = useState<"table" | "cards">("table");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const [extendDate, setExtendDate] = useState("");
  const [noteInput, setNoteInput] = useState("");
  const [returnNotes, setReturnNotes] = useState("Returned cleanly and inspected.");
  const [extraCharges, setExtraCharges] = useState("0");
  const [reminderPreview, setReminderPreview] = useState<{
    message_en: string;
    message_ar: string;
    whatsapp_url: string;
    sms_text: string;
  } | null>(null);

  const queryStr = useMemo(() => {
    const p = new URLSearchParams();
    if (statusFilter) p.set("status", statusFilter);
    if (branchFilter) p.set("branch_id", branchFilter);
    if (dateFrom) p.set("date_from", dateFrom);
    if (dateTo) p.set("date_to", dateTo);
    if (searchText.trim()) p.set("q", searchText.trim());
    const qs = p.toString();
    return qs ? `?${qs}` : "";
  }, [statusFilter, branchFilter, dateFrom, dateTo, searchText]);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["rentals-tracker", tenant.companyId, tenant.branchId, queryStr],
    queryFn: () => apiRequest<RentalTrackerResponse>(`/rentals/tracker${queryStr}`, { tenant }),
    enabled: Boolean(tenant.accessToken && tenant.companyId),
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetch(), 30000);

  const items = data?.items ?? [];
  const selected: RentalTrackerItem | null =
    selectedId ? items.find((i) => i.id === selectedId) ?? null : null;

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["rentals-tracker"] });
    void qc.invalidateQueries({ queryKey: ["rentals-contracts"] });
    void qc.invalidateQueries({ queryKey: ["rentals-summary"] });
    void qc.invalidateQueries({ queryKey: ["dashboard-summary"] });
    void qc.invalidateQueries({ queryKey: ["workspace-notifications"] });
  };

  const returnMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/rentals/contracts/${id}/return`, {
        method: "POST",
        body: JSON.stringify({
          return_notes: returnNotes.trim() || "Returned",
          extra_charges_aed: Number(extraCharges || 0),
        }),
        tenant,
      }),
    onSuccess: () => {
      invalidateAll();
      setSelectedId(null);
      showToast({ variant: "success", title: t("tracker.toastReturned") });
    },
    onError: (err) =>
      showToast({
        variant: "error",
        title: "Return failed",
        message: err instanceof ApiError ? err.message : "Could not complete return",
      }),
  });

  const reminderMut = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ message_en: string; message_ar: string; whatsapp_url: string; sms_text: string }>(
        `/rentals/contracts/${id}/reminder`,
        {
          method: "POST",
          body: JSON.stringify({ channel: "all" }),
          tenant,
        },
      ),
    onSuccess: (res) => {
      setReminderPreview(res);
      invalidateAll();
      showToast({ variant: "success", title: t("tracker.toastReminder") });
    },
    onError: (err) =>
      showToast({
        variant: "error",
        title: "Reminder failed",
        message: err instanceof ApiError ? err.message : "Failed to dispatch reminder",
      }),
  });

  const extendMut = useMutation({
    mutationFn: ({ id, newEnd }: { id: string; newEnd: string }) =>
      apiRequest(`/rentals/contracts/${id}/extend`, {
        method: "POST",
        body: JSON.stringify({ new_end_date: newEnd }),
        tenant,
      }),
    onSuccess: () => {
      setExtendDate("");
      invalidateAll();
      showToast({ variant: "success", title: t("tracker.toastExtended") });
    },
    onError: (err) =>
      showToast({
        variant: "error",
        title: "Extension failed",
        message: err instanceof ApiError ? err.message : "Could not extend rental",
      }),
  });

  const noteMut = useMutation({
    mutationFn: ({ id, note }: { id: string; note: string }) =>
      apiRequest(`/rentals/contracts/${id}/note`, {
        method: "POST",
        body: JSON.stringify({ note }),
        tenant,
      }),
    onSuccess: () => {
      setNoteInput("");
      invalidateAll();
      showToast({ variant: "success", title: t("tracker.toastNote") });
    },
    onError: (err) =>
      showToast({
        variant: "error",
        title: "Note failed",
        message: err instanceof ApiError ? err.message : "Could not log note",
      }),
  });

  const applyStatusChip = (nextStatus: string) => {
    const val = statusFilter === nextStatus ? "" : nextStatus;
    setStatusFilter(val);
    const next = new URLSearchParams(searchParams);
    if (val) next.set("status", val);
    else next.delete("status");
    setSearchParams(next, { replace: true });
  };

  const formatDelta = (it: RentalTrackerItem) => {
    if (it.status_bucket === "returned") return t("tracker.status.returned");
    if (it.hours_delta < 0) {
      const hrs = Math.abs(Math.round(it.hours_delta));
      return hrs >= 24 ? `${Math.floor(hrs / 24)}d ${hrs % 24}h overdue` : `${hrs}h overdue`;
    }
    if (it.hours_delta < 24) return `${Math.max(0, Math.round(it.hours_delta))}h left`;
    return `${it.days_delta}d left`;
  };

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-4">
      {/* KPI Filter Chips */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          { key: "on_time", label: t("tracker.kpi.outNow"), value: data?.kpis.out_now ?? 0, tone: "border-emerald-500/35 text-emerald-300" },
          { key: "due_today", label: t("tracker.kpi.dueToday"), value: data?.kpis.due_today ?? 0, tone: "border-amber-500/35 text-amber-300" },
          { key: "overdue", label: t("tracker.kpi.overdue"), value: data?.kpis.overdue ?? 0, tone: "border-rose-500/40 text-rose-300" },
          { key: "returned", label: t("tracker.kpi.returnedWeek"), value: data?.kpis.returned_this_week ?? 0, tone: "border-sky-500/35 text-sky-300" },
        ].map((chip) => {
          const active = statusFilter === chip.key;
          return (
            <button
              key={chip.key}
              type="button"
              onClick={() => applyStatusChip(chip.key)}
              className={`rounded-xl border p-3.5 text-start transition-colors ${
                active ? "bg-gold-500/15 border-gold-400" : `bg-navy-900/90 ${chip.tone} hover:border-gold-500/50`
              }`}
            >
              <div className="text-[11px] text-slate-400">{chip.label}</div>
              <div className="mt-1 text-xl font-bold font-mono text-white">
                <bdi dir="ltr">{chip.value}</bdi>
              </div>
            </button>
          );
        })}
      </div>

      {/* Policy & Controls Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-navy-900/80 px-4 py-2.5 text-xs">
        <div className="flex items-center gap-2 text-slate-300">
          <Clock className="h-3.5 w-3.5 text-gold-400 shrink-0" />
          <span>{data?.late_fee_policy ?? "UAE Late-Return Policy"}</span>
        </div>
        <div className="flex items-center gap-2">
          <RefreshStatusBar lastUpdated={lastUpdated} isRefreshing={isRefreshing} onRefresh={() => void triggerRefresh()} />
          <div className="inline-flex rounded-lg border border-slate-700 bg-navy-950 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("table")}
              aria-label="Table view"
              className={`rounded px-2 py-1 text-xs ${viewMode === "table" ? "bg-gold-500 text-navy-950 font-semibold" : "text-slate-300"}`}
            >
              <List className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode("cards")}
              aria-label="Cards view"
              className={`rounded px-2 py-1 text-xs ${viewMode === "cards" ? "bg-gold-500 text-navy-950 font-semibold" : "text-slate-300"}`}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
            </button>
          </div>
          <ExportCsvButton
            disabled={items.length === 0}
            onClick={() =>
              downloadCsv(
                "mobilityos-rental-tracker.csv",
                ["Contract #", "Renter", "Phone", "Vehicle", "Plate", "Branch", "Pickup", "Due Return", "Delta", "Late Fee AED", "Status"],
                items.map((it) => [
                  it.contract_number,
                  it.renter_name,
                  it.renter_phone ?? "",
                  it.vehicle_label,
                  it.plate_number,
                  it.branch_code,
                  it.pickup_datetime,
                  it.due_return_datetime,
                  formatDelta(it),
                  it.estimated_late_fee_aed,
                  it.status_bucket,
                ]),
              )
            }
          />
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 rounded-xl border border-slate-800 bg-navy-900/90 p-3.5">
        <input
          type="text"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder={t("tracker.searchPlaceholder")}
          aria-label={t("tracker.searchPlaceholder")}
          className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-gold-500 focus:outline-none"
        />
        <select
          value={statusFilter}
          onChange={(e) => applyStatusChip(e.target.value)}
          aria-label="Filter tracker status"
          className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-gold-500 focus:outline-none"
        >
          <option value="">All Statuses</option>
          <option value="on_time">{t("tracker.status.on_time")}</option>
          <option value="due_today">{t("tracker.status.due_today")}</option>
          <option value="overdue">{t("tracker.status.overdue")}</option>
          <option value="returned">{t("tracker.status.returned")}</option>
        </select>
        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          aria-label="Filter tracker branch"
          className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-gold-500 focus:outline-none"
        >
          <option value="">All Scoped Branches</option>
          {branches.map((br) => (
            <option key={br.id} value={br.id}>
              {br.code} — {br.name}
            </option>
          ))}
        </select>
        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          aria-label="Tracker from date"
          className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-gold-500 focus:outline-none"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          aria-label="Tracker to date"
          className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-gold-500 focus:outline-none"
        />
      </div>

      {/* Main List / Cards */}
      {isLoading ? (
        <div className="h-44 animate-pulse rounded-xl border border-slate-800 bg-navy-900/70" />
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-8 text-center text-xs text-slate-400">
          {t("tracker.empty")}
        </div>
      ) : viewMode === "cards" ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {items.map((it) => (
            <div
              key={it.id}
              className="rounded-xl border border-slate-800 bg-navy-900/90 p-4 flex flex-col justify-between gap-3"
            >
              <div className="space-y-2.5">
                <VehicleIllustration
                  category={it.vehicle_category}
                  colour={it.vehicle_colour}
                  plateNumber={it.plate_number}
                  model={it.vehicle_label}
                  slug={it.vehicle_slug}
                />
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-mono text-xs font-bold text-gold-400">
                      <bdi dir="ltr">{it.contract_number}</bdi>
                    </div>
                    <div className="text-sm font-semibold text-white">{it.renter_name}</div>
                    <div className="text-[11px] text-slate-400 flex items-center gap-1 font-mono">
                      {it.phone_masked && <Lock className="h-3 w-3 text-amber-400" />}
                      <bdi dir="ltr">{it.renter_phone ?? "N/A"}</bdi>
                    </div>
                  </div>
                  <StatusBadge status={it.status_bucket} />
                </div>
                <div className="grid grid-cols-2 gap-2 text-[11px] rounded-lg border border-slate-800 bg-navy-950/70 p-2.5">
                  <div>
                    <span className="text-slate-400 block">Due Return</span>
                    <bdi dir="ltr" className="font-mono text-slate-200">{it.due_return_datetime.slice(0, 16).replace("T", " ")}</bdi>
                  </div>
                  <div>
                    <span className="text-slate-400 block">Delta / Fee</span>
                    <span className={`font-mono font-semibold ${it.status_bucket === "overdue" ? "text-rose-300" : "text-emerald-300"}`}>
                      <bdi dir="ltr">{formatDelta(it)}</bdi>
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedId(it.id);
                  setReminderPreview(null);
                  setExtendDate(it.due_return_datetime.slice(0, 10));
                }}
                className="w-full rounded-lg border border-slate-700 bg-navy-950 py-2 text-xs font-medium text-gold-300 hover:border-gold-500/60"
              >
                {t("tracker.openTimeline")}
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-slate-800 bg-navy-900/90 overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-800 bg-navy-950/80 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2.5 px-3 text-start">Contract</th>
                <th className="py-2.5 px-3 text-start">Renter & Phone</th>
                <th className="py-2.5 px-3 text-start">Vehicle & Plate</th>
                <th className="py-2.5 px-3 text-start">Branch</th>
                <th className="py-2.5 px-3 text-start">Pickup / Due Return</th>
                <th className="py-2.5 px-3 text-start">Time Delta</th>
                <th className="py-2.5 px-3 text-start">Deposit / Late Fee</th>
                <th className="py-2.5 px-3 text-start">Status</th>
                <th className="py-2.5 px-3 text-end">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {items.map((it) => (
                <tr key={it.id} className="hover:bg-navy-950/50">
                  <td className="py-2.5 px-3 font-mono font-semibold text-gold-400">
                    <bdi dir="ltr">{it.contract_number}</bdi>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="font-medium text-white">{it.renter_name}</div>
                    <div className="text-[11px] font-mono text-slate-400 flex items-center gap-1">
                      {it.phone_masked && <Lock className="h-3 w-3 text-amber-400" />}
                      <bdi dir="ltr">{it.renter_phone ?? "—"}</bdi>
                    </div>
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="text-slate-200">{it.vehicle_label}</div>
                    <div className="text-[11px] font-mono text-sky-300"><bdi dir="ltr">{it.plate_number}</bdi></div>
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-300"><bdi dir="ltr">{it.branch_code}</bdi></td>
                  <td className="py-2.5 px-3 font-mono text-[11px] text-slate-300">
                    <div><bdi dir="ltr">{it.pickup_datetime.slice(0, 10)}</bdi></div>
                    <div className="text-slate-400"><bdi dir="ltr">→ {it.due_return_datetime.slice(0, 16).replace("T", " ")}</bdi></div>
                  </td>
                  <td className={`py-2.5 px-3 font-mono font-semibold ${it.status_bucket === "overdue" ? "text-rose-300" : it.status_bucket === "due_today" ? "text-amber-300" : "text-emerald-300"}`}>
                    <bdi dir="ltr">{formatDelta(it)}</bdi>
                  </td>
                  <td className="py-2.5 px-3 font-mono">
                    <div className="text-slate-200"><bdi dir="ltr">AED {Number(it.deposit_aed).toLocaleString("en-AE")}</bdi></div>
                    {Number(it.estimated_late_fee_aed) > 0 && (
                      <div className="text-[11px] text-rose-300"><bdi dir="ltr">+AED {it.estimated_late_fee_aed}</bdi></div>
                    )}
                  </td>
                  <td className="py-2.5 px-3"><StatusBadge status={it.status_bucket} /></td>
                  <td className="py-2.5 px-3 text-end">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedId(it.id);
                        setReminderPreview(null);
                        setExtendDate(it.due_return_datetime.slice(0, 10));
                      }}
                      className="rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-1 text-[11px] font-medium text-gold-300 hover:border-gold-500/60"
                    >
                      {t("tracker.manageBtn")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Detail & Timeline Drawer */}
      {selected && (
        <div
          role="dialog"
          aria-label={`${selected.contract_number} tracker details`}
          className="fixed inset-0 z-50 flex justify-end bg-black/70"
        >
          <div className="h-full w-full max-w-lg overflow-y-auto border-s border-slate-800 bg-navy-900 p-6 space-y-5">
            <div className="flex items-start justify-between border-b border-slate-800 pb-3">
              <div>
                <div className="font-mono text-xs font-bold text-gold-400">
                  <bdi dir="ltr">{selected.contract_number}</bdi>
                </div>
                <h3 className="mt-0.5 text-base font-bold text-white">{selected.renter_name}</h3>
                <p className="text-xs text-slate-400">
                  {selected.vehicle_label} • <bdi dir="ltr" className="font-mono">{selected.plate_number}</bdi>
                </p>
              </div>
              <button
                type="button"
                aria-label="Close tracker drawer"
                onClick={() => setSelectedId(null)}
                className="rounded-lg border border-slate-700 p-1 text-slate-300 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-navy-950/70 p-3.5 text-xs">
              <StatusBadge status={selected.status_bucket} />
              <span className="font-mono text-slate-200"><bdi dir="ltr">{formatDelta(selected)}</bdi></span>
              {Number(selected.estimated_late_fee_aed) > 0 && (
                <span className="font-mono font-bold text-rose-300">
                  Late Fee: <bdi dir="ltr">AED {selected.estimated_late_fee_aed}</bdi>
                </span>
              )}
            </div>

            {/* Actions */}
            {canManage && selected.contract_status !== "completed" ? (
              <div className="space-y-3 border-b border-slate-800 pb-4 text-xs">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={reminderMut.isPending}
                    onClick={() => reminderMut.mutate(selected.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-sky-500/40 bg-sky-500/15 px-3 py-1.5 font-semibold text-sky-200 hover:bg-sky-500/25"
                  >
                    <Send className="h-3.5 w-3.5" /> {t("tracker.sendReminder")}
                  </button>
                  <button
                    type="button"
                    disabled={returnMut.isPending}
                    onClick={() => returnMut.mutate(selected.id)}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-navy-950 hover:bg-emerald-400"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" /> {t("tracker.markReturned")}
                  </button>
                </div>

                {/* Mark returned optional notes & extra charge */}
                <div className="grid grid-cols-3 gap-2">
                  <input
                    type="text"
                    value={returnNotes}
                    onChange={(e) => setReturnNotes(e.target.value)}
                    placeholder="Return condition notes"
                    className="col-span-2 rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-1.5 text-white"
                  />
                  <input
                    type="number"
                    min="0"
                    step="10"
                    value={extraCharges}
                    onChange={(e) => setExtraCharges(e.target.value)}
                    placeholder="Extra AED"
                    aria-label="Extra charges AED"
                    className="rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-1.5 font-mono text-white"
                  />
                </div>

                {/* Extend Rental */}
                <div className="flex items-center gap-2">
                  <input
                    type="date"
                    value={extendDate}
                    onChange={(e) => setExtendDate(e.target.value)}
                    aria-label="New extension return date"
                    className="flex-1 rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-1.5 text-white"
                  />
                  <button
                    type="button"
                    disabled={!extendDate || extendMut.isPending}
                    onClick={() => extendMut.mutate({ id: selected.id, newEnd: extendDate })}
                    className="inline-flex items-center gap-1 rounded-lg border border-gold-500/50 bg-gold-500/15 px-3 py-1.5 font-semibold text-gold-300 hover:bg-gold-500/25 disabled:opacity-50"
                  >
                    <CalendarClock className="h-3.5 w-3.5" /> {t("tracker.extendBtn")}
                  </button>
                </div>

                {/* Log Note */}
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder={t("tracker.notePlaceholder")}
                    className="flex-1 rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-1.5 text-white"
                  />
                  <button
                    type="button"
                    disabled={noteInput.trim().length < 2 || noteMut.isPending}
                    onClick={() => noteMut.mutate({ id: selected.id, note: noteInput.trim() })}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-navy-950 px-3 py-1.5 font-medium text-slate-200 hover:border-gold-500/50 disabled:opacity-50"
                  >
                    <MessageSquarePlus className="h-3.5 w-3.5" /> {t("tracker.logNoteBtn")}
                  </button>
                </div>

                {reminderPreview && (
                  <div className="rounded-xl border border-sky-500/35 bg-sky-500/10 p-3 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-sky-200">EN / AR Reminder Prepared</span>
                      <a
                        href={reminderPreview.whatsapp_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-emerald-300 hover:underline font-semibold"
                      >
                        WhatsApp <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                    <p className="text-[11px] text-slate-200 whitespace-pre-wrap">{reminderPreview.sms_text}</p>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard?.writeText(reminderPreview.sms_text);
                        showToast({ variant: "info", title: "Copied SMS text" });
                      }}
                      className="inline-flex items-center gap-1 rounded border border-slate-700 bg-navy-950 px-2 py-1 text-[10px] text-slate-200"
                    >
                      <Copy className="h-3 w-3" /> Copy EN & AR SMS
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-xl border border-slate-800 bg-navy-950/60 p-3 text-xs text-slate-400 flex items-center gap-2">
                {selected.contract_status === "completed" ? (
                  <RotateCcw className="h-4 w-4 text-sky-400" />
                ) : (
                  <AlertTriangle className="h-4 w-4 text-amber-400" />
                )}
                <span>
                  {selected.contract_status === "completed"
                    ? "Contract already returned and invoiced."
                    : "Read-only role: operational timeline visible."}
                </span>
              </div>
            )}

            {/* Timeline */}
            <div className="space-y-2">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {t("tracker.timelineTitle")}
              </div>
              <div className="space-y-2">
                {selected.timeline.map((ev, idx) => (
                  <div key={`${ev.timestamp}-${idx}`} className="rounded-xl border border-slate-800 bg-navy-950/70 p-3 text-xs">
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-semibold text-white">{ev.label}</span>
                      <bdi dir="ltr" className="font-mono">{ev.timestamp.slice(0, 16).replace("T", " ")}</bdi>
                    </div>
                    {ev.detail && <p className="mt-1 text-slate-300 whitespace-pre-wrap">{ev.detail}</p>}
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
