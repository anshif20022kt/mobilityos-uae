import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  GitBranch,
  Inbox,
  Lock,
  MessageSquareText,
  Send,
  ShieldAlert,
  Sparkles,
  XCircle,
} from "lucide-react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { AccessRestrictedCard } from "../../components/AccessRestrictedCard";
import { ExportCsvButton, RefreshStatusBar, usePageAutoRefresh } from "../../components/DataTableUtils";
import { StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/ToastContext";
import { apiRequest, ApiError } from "../../lib/api";
import { downloadCsv } from "../../lib/validation";
import type { Branch, PortalChatMessage, PortalEnquiry } from "../../types/api";
import { CustomerDeskAssistantInsights } from "./CustomerDeskAssistantInsights";

interface DeskListResponse {
  items: PortalEnquiry[];
  total: number;
  unread_count: number;
  open_count: number;
}

interface DeskDetailResponse {
  enquiry: PortalEnquiry;
  chat_transcript: PortalChatMessage[];
}

export function CustomerDeskPage() {
  const { accessToken, companyId, branchId, user, hasPermission } = useAuth();
  const { t, lang, isRtl } = useLanguage();
  const { showToast } = useToast();
  const queryClient = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [typeFilter, setTypeFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [branchFilter, setBranchFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [searchText, setSearchText] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(() => searchParams.get("enquiry"));

  const [replyText, setReplyText] = useState("");
  const [declineReason, setDeclineReason] = useState("");
  const [showDeclineBox, setShowDeclineBox] = useState(false);
  const [targetBranchId, setTargetBranchId] = useState("");
  const [activeTab, setActiveTab] = useState<"enquiries" | "assistant">(
    () => (searchParams.get("tab") === "assistant" ? "assistant" : "enquiries"),
  );

  useEffect(() => {
    const paramId = searchParams.get("enquiry");
    if (paramId) setSelectedId(paramId);
  }, [searchParams]);

  const { data: branches = [] } = useQuery({
    queryKey: ["branches", companyId],
    queryFn: () => apiRequest<Branch[]>("/branches", { tenant: { accessToken, companyId } }),
    enabled: Boolean(accessToken && companyId && hasPermission("branches:read")),
  });

  const queryStr = (() => {
    const p = new URLSearchParams();
    if (typeFilter) p.set("type", typeFilter);
    if (statusFilter) p.set("status", statusFilter);
    if (branchFilter) p.set("branch_id", branchFilter);
    if (dateFrom) p.set("date_from", dateFrom);
    if (dateTo) p.set("date_to", dateTo);
    if (searchText.trim()) p.set("q", searchText.trim());
    const qs = p.toString();
    return qs ? `?${qs}` : "";
  })();

  const {
    data: listData,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: [
      "customer-desk-enquiries",
      companyId,
      branchId,
      typeFilter,
      statusFilter,
      branchFilter,
      dateFrom,
      dateTo,
      searchText,
    ],
    queryFn: () =>
      apiRequest<DeskListResponse>(`/customer-desk/enquiries${queryStr}`, {
        tenant: { accessToken, companyId, branchId },
      }),
    enabled: Boolean(accessToken && companyId && hasPermission("portal:read")),
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetch(), 20000);

  const items = listData?.items ?? [];
  const activeId = selectedId && items.some((i) => i.id === selectedId) ? selectedId : items[0]?.id ?? null;

  const { data: detailData, isLoading: detailLoading } = useQuery({
    queryKey: ["customer-desk-detail", companyId, branchId, activeId],
    queryFn: () =>
      apiRequest<DeskDetailResponse>(`/customer-desk/enquiries/${activeId}`, {
        tenant: { accessToken, companyId, branchId },
      }),
    enabled: Boolean(accessToken && companyId && activeId && hasPermission("portal:read")),
  });

  const { data: triageList = [] } = useQuery({
    queryKey: ["customer-desk-triage", companyId, branchId],
    queryFn: () =>
      apiRequest<
        Array<{
          enquiry_id: string;
          reference_code: string;
          urgency_score: number;
          priority_band: "urgent" | "normal" | "low";
          suggested_decision: "approve" | "decline" | "reply";
          triage_label: string;
          reasons_en: string[];
          reasons_ar: string[];
        }>
      >("/customer-desk/enquiries/triage", {
        tenant: { accessToken, companyId, branchId },
      }),
    enabled: Boolean(accessToken && companyId && hasPermission("portal:read")),
  });
  const triageById = new Map((Array.isArray(triageList) ? triageList : []).map((tr) => [tr.enquiry_id, tr]));

  const selected = detailData?.enquiry ?? items.find((i) => i.id === activeId) ?? null;
  const transcript = detailData?.chat_transcript ?? [];

  useEffect(() => {
    if (selected?.branch_id) {
      setTargetBranchId(selected.branch_id);
    }
  }, [selected?.id, selected?.branch_id]);

  const invalidateDesk = () => {
    void queryClient.invalidateQueries({ queryKey: ["customer-desk-enquiries"] });
    void queryClient.invalidateQueries({ queryKey: ["customer-desk-detail"] });
    void queryClient.invalidateQueries({ queryKey: ["workspace-notifications"] });
    void queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
  };

  const approveMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ enquiry: PortalEnquiry; idempotent: boolean }>(
        `/customer-desk/enquiries/${id}/approve`,
        {
          method: "POST",
          body: JSON.stringify({}),
          tenant: { accessToken, companyId, branchId },
        },
      ),
    onSuccess: (res) => {
      invalidateDesk();
      const extra = res.enquiry.created_contract_id
        ? `Reserved Contract (${res.enquiry.reference_code})`
        : res.enquiry.created_job_card_id
          ? `Job Card Scheduled (${res.enquiry.reference_code})`
          : res.enquiry.reference_code;
      showToast({ variant: "success", title: "Enquiry approved", message: extra });
    },
    onError: (err) => {
      showToast({
        variant: "error",
        title: "Approve blocked",
        message: err instanceof ApiError ? err.message : "Could not approve enquiry",
      });
    },
  });

  const declineMutation = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      apiRequest<{ enquiry: PortalEnquiry }>(`/customer-desk/enquiries/${id}/decline`, {
        method: "POST",
        body: JSON.stringify({ reason }),
        tenant: { accessToken, companyId, branchId },
      }),
    onSuccess: () => {
      setDeclineReason("");
      setShowDeclineBox(false);
      invalidateDesk();
      showToast({ variant: "info", title: "Enquiry declined" });
    },
    onError: (err) => {
      showToast({
        variant: "error",
        title: "Decline failed",
        message: err instanceof ApiError ? err.message : "Failed to decline enquiry",
      });
    },
  });

  const replyMutation = useMutation({
    mutationFn: ({ id, reply }: { id: string; reply: string }) =>
      apiRequest<{ enquiry: PortalEnquiry }>(`/customer-desk/enquiries/${id}/reply`, {
        method: "POST",
        body: JSON.stringify({ reply }),
        tenant: { accessToken, companyId, branchId },
      }),
    onSuccess: () => {
      setReplyText("");
      invalidateDesk();
      showToast({ variant: "success", title: "Reply posted to customer portal" });
    },
    onError: (err) => {
      showToast({
        variant: "error",
        title: "Reply failed",
        message: err instanceof ApiError ? err.message : "Failed to post reply",
      });
    },
  });

  const assignBranchMutation = useMutation({
    mutationFn: ({ id, nextBranch }: { id: string; nextBranch: string }) =>
      apiRequest<{ enquiry: PortalEnquiry }>(`/customer-desk/enquiries/${id}/assign-branch`, {
        method: "POST",
        body: JSON.stringify({ branch_id: nextBranch }),
        tenant: { accessToken, companyId, branchId },
      }),
    onSuccess: () => {
      invalidateDesk();
      showToast({ variant: "success", title: "Branch reassigned" });
    },
    onError: (err) => {
      showToast({
        variant: "error",
        title: "Branch assign failed",
        message: err instanceof ApiError ? err.message : "Could not reassign branch",
      });
    },
  });

  const completeMutation = useMutation({
    mutationFn: (id: string) =>
      apiRequest<{ enquiry: PortalEnquiry }>(`/customer-desk/enquiries/${id}/complete`, {
        method: "POST",
        tenant: { accessToken, companyId, branchId },
      }),
    onSuccess: () => {
      invalidateDesk();
      showToast({ variant: "success", title: "Enquiry marked completed" });
    },
    onError: (err) => {
      showToast({
        variant: "error",
        title: "Update failed",
        message: err instanceof ApiError ? err.message : "Could not mark completed",
      });
    },
  });

  const hasManagePerm = hasPermission("portal:manage");
  const isSupervisorRestricted =
    !user?.is_superadmin && user?.active_role_code === "operations_supervisor" && selected?.enquiry_type === "rental";
  const canActOnSelected = Boolean(selected && hasManagePerm && !isSupervisorRestricted);

  const quoteObj = selected?.quote_snapshot as
    | { days?: number; total_aed?: string | number; vat_amount_aed?: string | number; deposit_aed?: string | number }
    | null
    | undefined;

  if (!hasPermission("portal:read")) {
    return <AccessRestrictedCard permission="portal:read" />;
  }

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-6">
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-gold-400">
            <Inbox className="h-3.5 w-3.5" />
            Release 2.2 • Customer Portal Operations
          </div>
          <h1 className="mt-1 text-2xl font-bold text-white">{t("desk.title")}</h1>
          <p className="mt-1 text-xs text-slate-400">{t("desk.subtitle")}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
            Unread: <bdi dir="ltr">{listData?.unread_count ?? 0}</bdi>
          </span>
          <span className="rounded-full border border-sky-500/40 bg-sky-500/10 px-3 py-1 text-xs font-semibold text-sky-300">
            Open: <bdi dir="ltr">{listData?.open_count ?? 0}</bdi>
          </span>
          <RefreshStatusBar lastUpdated={lastUpdated} isRefreshing={isRefreshing} onRefresh={() => void triggerRefresh()} />
          <ExportCsvButton
            disabled={items.length === 0}
            onClick={() =>
              downloadCsv(
                "mobilityos-customer-desk.csv",
                ["Reference", "Type", "Status", "Branch", "Customer Email", "Customer Name", "Vehicle / Service", "Notes", "Created At"],
                items.map((it) => [
                  it.reference_code,
                  it.enquiry_type,
                  it.status,
                  it.branch_code ?? it.branch_id,
                  it.customer_email ?? "",
                  it.customer_name ?? "",
                  it.vehicle_label ?? it.service_type ?? "",
                  it.notes ?? "",
                  it.created_at,
                ]),
              )
            }
          />
        </div>
      </div>

      {/* Mode Tab Bar: Enquiries Queue | Assistant Insights */}
      <div
        role="tablist"
        aria-label="Customer Desk sections"
        className="inline-flex rounded-xl border border-slate-800 bg-navy-900/90 p-1 gap-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "enquiries"}
          data-testid="desk-tab-enquiries"
          onClick={() => setActiveTab("enquiries")}
          className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors ${
            activeTab === "enquiries"
              ? "bg-gold-500 text-navy-950"
              : "text-slate-300 hover:bg-navy-800 hover:text-white"
          }`}
        >
          {t("desk.tab.enquiries")}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === "assistant"}
          data-testid="desk-tab-assistant"
          onClick={() => setActiveTab("assistant")}
          className={`rounded-lg px-4 py-1.5 text-xs font-semibold transition-colors ${
            activeTab === "assistant"
              ? "bg-gold-500 text-navy-950"
              : "text-slate-300 hover:bg-navy-800 hover:text-white"
          }`}
        >
          {t("desk.tab.assistant")}
        </button>
      </div>

      {activeTab === "assistant" ? (
        <CustomerDeskAssistantInsights />
      ) : (
        <>
          {/* Filters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 rounded-2xl border border-slate-800/90 bg-navy-900/90 p-4">
        <input
          type="text"
          value={searchText}
          onChange={(e) => setSearchText(e.target.value)}
          placeholder="Search ref, email, plate..."
          aria-label="Search customer enquiries"
          className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-gold-500 focus:outline-none"
        />
        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value)}
          aria-label="Filter by enquiry type"
          className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-gold-500 focus:outline-none"
        >
          <option value="">All Types</option>
          <option value="rental">Rental</option>
          <option value="service">Service</option>
          <option value="general">General / Chat</option>
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          aria-label="Filter by status"
          className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-gold-500 focus:outline-none"
        >
          <option value="">All Statuses</option>
          <option value="submitted">Submitted</option>
          <option value="under_review">Under Review</option>
          <option value="approved">Approved</option>
          <option value="declined">Declined</option>
          <option value="completed">Completed</option>
        </select>
        <select
          value={branchFilter}
          onChange={(e) => setBranchFilter(e.target.value)}
          aria-label="Filter by branch"
          className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-gold-500 focus:outline-none"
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
          aria-label="Filter from date"
          className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-gold-500 focus:outline-none"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          aria-label="Filter to date"
          className="rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-gold-500 focus:outline-none"
        />
      </div>

      {/* Inbox + Detail Split */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Inbox list */}
        <div className="xl:col-span-7 rounded-2xl border border-slate-800/90 bg-navy-900/90 overflow-hidden">
          <div className="border-b border-slate-800 px-4 py-3 flex items-center justify-between">
            <span className="text-xs font-semibold text-white">
              Enquiry Queue (<bdi dir="ltr">{items.length}</bdi>)
            </span>
          </div>

          {isLoading ? (
            <div className="p-8 text-center text-xs text-slate-400">Loading scoped customer enquiries...</div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-400">No enquiries match the active branch scope and filters.</div>
          ) : (
            <div className="divide-y divide-slate-800/70 max-h-[680px] overflow-y-auto">
              {items.map((item) => {
                const isSelected = activeId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setSearchParams({ enquiry: item.id });
                    }}
                    className={`w-full text-start px-4 py-3.5 transition-colors flex flex-col gap-1.5 ${
                      isSelected ? "bg-gold-500/10 border-s-2 border-gold-400" : "hover:bg-navy-950/60"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {item.is_unread_admin && (
                          <span className="h-2 w-2 rounded-full bg-amber-400" title="Unread" />
                        )}
                        <span className="font-mono text-xs font-semibold text-gold-400">
                          <bdi dir="ltr">{item.reference_code}</bdi>
                        </span>
                        <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                          {item.enquiry_type}
                        </span>
                        {item.branch_code && (
                          <span className="font-mono text-[10px] text-sky-300">
                            <bdi dir="ltr">{item.branch_code}</bdi>
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5">
                        {triageById.get(item.id) && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[10px] font-mono font-semibold ${
                              triageById.get(item.id)!.priority_band === "urgent"
                                ? "bg-rose-500/20 text-rose-300"
                                : "bg-sky-500/15 text-sky-300"
                            }`}
                          >
                            <bdi dir="ltr">{triageById.get(item.id)!.urgency_score}</bdi>
                          </span>
                        )}
                        <StatusBadge status={item.status} />
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-medium text-white">
                        {item.customer_name || "Portal Customer"}{" "}
                        <span className="text-slate-400 font-mono text-[11px]">
                          (<bdi dir="ltr">{item.customer_email}</bdi>)
                        </span>
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        <bdi dir="ltr">{item.created_at.slice(0, 10)}</bdi>
                      </span>
                    </div>

                    {(item.vehicle_label || item.service_type || item.notes) && (
                      <p className="text-xs text-slate-300 line-clamp-1">
                        {item.vehicle_label || item.service_type || item.notes}
                      </p>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Enquiry Detail & Actions */}
        <div className="xl:col-span-5 rounded-2xl border border-slate-800/90 bg-navy-900/90 p-5 space-y-5">
          {!selected ? (
            <div className="py-12 text-center text-xs text-slate-400">
              Select an enquiry from the inbox to inspect timeline, quote and transcript.
            </div>
          ) : (
            <>
              <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
                <div>
                  <div className="font-mono text-sm font-bold text-gold-400">
                    <bdi dir="ltr">{selected.reference_code}</bdi>
                  </div>
                  <h2 className="mt-0.5 text-base font-semibold text-white">
                    {selected.customer_name || selected.customer_email}
                  </h2>
                  <p className="text-xs text-slate-400 font-mono">
                    <bdi dir="ltr">{selected.customer_email}</bdi>
                  </p>
                </div>
                <StatusBadge status={selected.status} />
              </div>

              {detailLoading && <p className="text-[11px] text-slate-400">Refreshing detail & transcript...</p>}

              <div className="grid grid-cols-2 gap-3 text-xs rounded-xl border border-slate-800 bg-navy-950/70 p-3.5">
                <div>
                  <span className="text-slate-400 block">Type</span>
                  <span className="font-semibold text-white capitalize">{selected.enquiry_type}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Branch</span>
                  <span className="font-mono text-sky-300">
                    <bdi dir="ltr">{selected.branch_code ?? selected.branch_id}</bdi>
                  </span>
                </div>
                {selected.vehicle_label && (
                  <div className="col-span-2">
                    <span className="text-slate-400 block">Vehicle</span>
                    <span className="text-white font-medium">{selected.vehicle_label}</span>
                  </div>
                )}
                {selected.start_date && selected.end_date && (
                  <div className="col-span-2">
                    <span className="text-slate-400 block">Rental Window</span>
                    <span className="font-mono text-white">
                      <bdi dir="ltr">{selected.start_date} → {selected.end_date}</bdi>
                    </span>
                  </div>
                )}
                {selected.service_type && (
                  <div className="col-span-2">
                    <span className="text-slate-400 block">Requested Service</span>
                    <span className="text-white font-medium">{selected.service_type}</span>
                    {selected.preferred_date && (
                      <span className="ms-2 font-mono text-slate-400">
                        (<bdi dir="ltr">{selected.preferred_date}</bdi>)
                      </span>
                    )}
                  </div>
                )}
                {quoteObj?.total_aed && (
                  <div className="col-span-2 border-t border-slate-800 pt-2 mt-1 flex items-center justify-between">
                    <span className="text-slate-400">
                      Quoted Total (incl. 5% VAT)
                    </span>
                    <span className="font-mono font-bold text-gold-400">
                      <bdi dir="ltr">AED {quoteObj.total_aed}</bdi>
                    </span>
                  </div>
                )}
              </div>

              {selected.notes && (
                <div className="rounded-xl border border-slate-800 bg-navy-950/60 p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
                    Customer Notes
                  </div>
                  <p className="text-xs text-slate-200 whitespace-pre-wrap">{selected.notes}</p>
                </div>
              )}

              {selected.admin_reply && (
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-sky-300 mb-1">
                    Latest Coordinator Reply
                  </div>
                  <p className="text-xs text-slate-100 whitespace-pre-wrap">{selected.admin_reply}</p>
                </div>
              )}

              {selected.decline_reason && (
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-300 mb-1">
                    Decline Reason
                  </div>
                  <p className="text-xs text-rose-100 whitespace-pre-wrap">{selected.decline_reason}</p>
                </div>
              )}

              {/* Rule-Based Enquiry Triage Suggestion */}
              {selected && triageById.get(selected.id) && (
                <div className="rounded-xl border border-gold-500/30 bg-gold-500/5 p-3.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-semibold text-gold-300">
                      <Sparkles className="h-3.5 w-3.5" />
                      <span>{t("desk.triage.title")}</span>
                      <span className="font-mono text-[10px] rounded bg-navy-950 px-1.5 py-0.5 text-slate-300">
                        <bdi dir="ltr">Score {triageById.get(selected.id)!.urgency_score}/100</bdi>
                      </span>
                    </div>
                    {hasManagePerm && !isSupervisorRestricted && (
                      <button
                        type="button"
                        disabled={approveMutation.isPending || declineMutation.isPending}
                        onClick={() => {
                          const tr = triageById.get(selected.id)!;
                          if (tr.suggested_decision === "approve" && canActOnSelected) {
                            approveMutation.mutate(selected.id);
                          } else if (tr.suggested_decision === "decline") {
                            setShowDeclineBox(true);
                            setDeclineReason(tr.reasons_en.join("; "));
                          } else {
                            setReplyText("Thank you — our UAE concierge team is reviewing your request now.");
                          }
                        }}
                        className="rounded-lg bg-gold-500 px-2.5 py-1 text-[11px] font-semibold text-navy-950 hover:bg-gold-400"
                      >
                        {t("desk.triage.apply")} ({triageById.get(selected.id)!.suggested_decision})
                      </button>
                    )}
                  </div>
                  <ul className="space-y-1 text-[11px] text-slate-300 list-disc ps-4">
                    {(lang === "ar"
                      ? triageById.get(selected.id)!.reasons_ar
                      : triageById.get(selected.id)!.reasons_en
                    ).map((r, i) => (
                      <li key={i}>{r}</li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Permission / Action Bar */}
              {!hasManagePerm ? (
                <div className="rounded-xl border border-slate-700 bg-slate-900/60 p-3 flex items-center gap-2 text-xs text-slate-300">
                  <Lock className="h-4 w-4 text-slate-400 shrink-0" />
                  Read-only role (`portal:read`): review timeline and transcripts without modifying bookings.
                </div>
              ) : isSupervisorRestricted ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 flex items-center gap-2 text-xs text-amber-200">
                  <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0" />
                  Operations Supervisor can approve or manage service enquiries only; rental approvals require Branch Manager or Group Executive.
                </div>
              ) : (
                <div className="space-y-3 border-t border-slate-800 pt-4">
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={!canActOnSelected || approveMutation.isPending || selected.status === "declined"}
                      onClick={() => approveMutation.mutate(selected.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2 text-xs font-semibold text-navy-950 hover:bg-emerald-400 disabled:opacity-50"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      {t("desk.approve")}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowDeclineBox((v) => !v)}
                      disabled={selected.status === "approved" || selected.status === "completed"}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-300 hover:bg-rose-500/20 disabled:opacity-50"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      {t("desk.decline")}
                    </button>
                    <button
                      type="button"
                      disabled={completeMutation.isPending || selected.status === "completed"}
                      onClick={() => completeMutation.mutate(selected.id)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-xs font-medium text-slate-200 hover:border-slate-500 disabled:opacity-50"
                    >
                      {t("desk.complete")}
                    </button>
                  </div>

                  {showDeclineBox && (
                    <div className="flex flex-col gap-2 rounded-xl border border-rose-500/30 bg-navy-950 p-3">
                      <input
                        type="text"
                        value={declineReason}
                        onChange={(e) => setDeclineReason(e.target.value)}
                        placeholder="Reason for declining enquiry (min 3 chars)"
                        className="rounded-lg border border-slate-700 bg-navy-900 px-3 py-1.5 text-xs text-white focus:border-rose-400 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={declineReason.trim().length < 3 || declineMutation.isPending}
                        onClick={() => declineMutation.mutate({ id: selected.id, reason: declineReason.trim() })}
                        className="self-end rounded-lg bg-rose-500 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-400 disabled:opacity-50"
                      >
                        Confirm Decline
                      </button>
                    </div>
                  )}

                  {/* Reply box */}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      placeholder="Write a reply visible in customer portal..."
                      className="flex-1 rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-gold-500 focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={replyText.trim().length < 2 || replyMutation.isPending}
                      onClick={() => replyMutation.mutate({ id: selected.id, reply: replyText.trim() })}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-gold-500 px-3 py-2 text-xs font-semibold text-navy-950 hover:bg-gold-400 disabled:opacity-50"
                    >
                      <Send className="h-3.5 w-3.5" />
                      {t("desk.reply")}
                    </button>
                  </div>

                  {/* Branch reassign */}
                  {branches.length > 1 && (
                    <div className="flex items-center gap-2">
                      <select
                        value={targetBranchId}
                        onChange={(e) => setTargetBranchId(e.target.value)}
                        aria-label="Target branch assignment"
                        className="flex-1 rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white focus:border-gold-500 focus:outline-none"
                      >
                        {branches.map((br) => (
                          <option key={br.id} value={br.id}>
                            {br.code} — {br.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={!targetBranchId || targetBranchId === selected.branch_id || assignBranchMutation.isPending}
                        onClick={() => assignBranchMutation.mutate({ id: selected.id, nextBranch: targetBranchId })}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-xs font-medium text-slate-200 hover:border-gold-500 disabled:opacity-50"
                      >
                        <GitBranch className="h-3.5 w-3.5" />
                        {t("desk.assignBranch")}
                      </button>
                    </div>
                  )}
                </div>
              )}

              {/* Timeline */}
              {selected.events?.length > 0 && (
                <div className="border-t border-slate-800 pt-4 space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Timeline
                  </div>
                  <div className="space-y-2 max-h-44 overflow-y-auto">
                    {selected.events.map((ev) => (
                      <div key={ev.id} className="rounded-lg border border-slate-800/80 bg-navy-950/60 px-3 py-2 text-xs">
                        <div className="flex items-center justify-between text-[11px] text-slate-400">
                          <span className="font-medium text-slate-200">{ev.actor_label}</span>
                          <span className="font-mono"><bdi dir="ltr">{ev.created_at.slice(0, 16).replace("T", " ")}</bdi></span>
                        </div>
                        {ev.note && <p className="mt-0.5 text-slate-300">{ev.note}</p>}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Assistant Transcript */}
              <div className="border-t border-slate-800 pt-4 space-y-2">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  <MessageSquareText className="h-3.5 w-3.5 text-sky-400" />
                  {t("desk.transcript")} (<bdi dir="ltr">{transcript.length}</bdi>)
                </div>
                {transcript.length === 0 ? (
                  <p className="text-xs text-slate-500">No assistant chat messages attached to this customer yet.</p>
                ) : (
                  <div className="space-y-2 max-h-56 overflow-y-auto">
                    {transcript.map((msg) => (
                      <div
                        key={msg.id}
                        className={`rounded-xl border px-3 py-2 text-xs ${
                          msg.role === "user"
                            ? "border-gold-500/25 bg-gold-500/5 text-slate-100"
                            : "border-slate-800 bg-navy-950/70 text-slate-300"
                        }`}
                      >
                        <div className="flex items-center justify-between text-[10px] font-mono text-slate-400 mb-0.5">
                          <span>{msg.role === "user" ? "Customer" : "Assistant"} ({msg.language})</span>
                          <span>{msg.intent ?? "chat"}</span>
                        </div>
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
        </>
      )}
    </div>
  );
}
