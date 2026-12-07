import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ClipboardList, RotateCw } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "../../app/LanguageContext";
import { StatusBadge } from "../../components/StatusBadge";
import type { PortalDashboardResponse, PortalEnquiry } from "../../types/api";
import { PortalShell } from "./PortalShell";
import { portalRequest } from "./portalApi";

const TIMELINE_STEPS = ["submitted", "under_review", "approved", "completed"] as const;
const SERVICE_STAGE_STEPS = ["received", "inspecting", "in_progress", "ready"] as const;

export function PortalEnquiriesPage() {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const { data: enquiries = [], isLoading } = useQuery({
    queryKey: ["portal-enquiries"],
    queryFn: () => portalRequest<PortalEnquiry[]>("/portal/enquiries"),
  });

  const { data: dashboard } = useQuery({
    queryKey: ["portal-dashboard"],
    queryFn: () => portalRequest<PortalDashboardResponse>("/portal/dashboard"),
  });

  const trackerById = new Map(
    (dashboard?.service_tracker ?? []).map((item) => [item.enquiry_id, item]),
  );

  const markReadMut = useMutation({
    mutationFn: (id: string) => portalRequest(`/portal/enquiries/${id}/mark-read`, { method: "POST" }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["portal-enquiries"] });
      await qc.invalidateQueries({ queryKey: ["portal-notifications"] });
      await qc.invalidateQueries({ queryKey: ["portal-dashboard"] });
    },
  });

  const markAllReadMut = useMutation({
    mutationFn: () => portalRequest("/portal/notifications/mark-all-read", { method: "POST" }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["portal-enquiries"] });
      await qc.invalidateQueries({ queryKey: ["portal-notifications"] });
      await qc.invalidateQueries({ queryKey: ["portal-dashboard"] });
    },
  });

  return (
    <PortalShell>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xl font-bold text-white">
            <ClipboardList className="h-5 w-5 text-gold-400" />
            <h1>{t("portal.enquiries.title")}</h1>
          </div>
          {enquiries.some((e) => e.is_unread_customer) && (
            <button
              type="button"
              onClick={() => markAllReadMut.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/15 px-3 py-1.5 text-xs font-medium text-emerald-300 hover:bg-emerald-500/25"
            >
              <Check className="h-3.5 w-3.5" /> {t("portal.dash.markAllRead")}
            </button>
          )}
        </div>

        {isLoading ? (
          <div className="h-40 animate-pulse rounded-xl bg-navy-900" />
        ) : enquiries.length === 0 ? (
          <div className="rounded-xl border border-slate-800 bg-navy-900/80 p-8 text-center text-xs text-slate-400">
            {t("portal.home.noEnquiries")}
          </div>
        ) : (
          <div className="space-y-4">
            {enquiries.map((enq) => {
              const terminalLabel = enq.status === "declined" ? "declined" : "approved";
              const activeIdx =
                enq.status === "submitted"
                  ? 0
                  : enq.status === "under_review"
                    ? 1
                    : enq.status === "approved" || enq.status === "declined"
                      ? 2
                      : 3;

              return (
                <div
                  key={enq.id}
                  className={`rounded-2xl border bg-navy-900/90 p-5 space-y-4 ${
                    enq.is_unread_customer ? "border-gold-500/60" : "border-slate-800"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-gold-400">
                          <bdi dir="ltr">{enq.reference_code}</bdi>
                        </span>
                        <span className="rounded bg-navy-950 px-2 py-0.5 text-[10px] uppercase text-slate-300">
                          {enq.enquiry_type}
                        </span>
                        <StatusBadge status={enq.status} />
                        {enq.is_unread_customer && (
                          <button
                            type="button"
                            onClick={() => markReadMut.mutate(enq.id)}
                            className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300"
                          >
                            <Check className="h-3 w-3" /> Mark Read
                          </button>
                        )}
                      </div>
                      <div className="mt-1 text-xs text-slate-300">
                        {enq.vehicle_label || enq.service_type || "General UAE Concierge"} • {enq.branch_name || enq.branch_code}
                      </div>
                      {enq.start_date && enq.end_date && (
                        <div className="text-[11px] font-mono text-slate-400">
                          <bdi dir="ltr">{enq.start_date} → {enq.end_date}</bdi>
                        </div>
                      )}
                    </div>

                    {enq.quote_snapshot && typeof enq.quote_snapshot.total_aed === "number" && (
                      <div className="text-end">
                        <div className="text-[10px] text-slate-400">Estimated Total (incl. 5% VAT)</div>
                        <div className="font-mono text-sm font-bold text-white">
                          <bdi dir="ltr">AED {Number(enq.quote_snapshot.total_aed).toLocaleString("en-AE")}</bdi>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Visual Status Stepper (Workshop stages for service, approval stepper for rentals) */}
                  {enq.enquiry_type === "service" && enq.status !== "declined" ? (
                    <div className="grid grid-cols-4 gap-2 text-[10px]">
                      {SERVICE_STAGE_STEPS.map((stage, idx) => {
                        const liveStage = trackerById.get(enq.id)?.stage ?? "received";
                        const done = idx <= SERVICE_STAGE_STEPS.indexOf(liveStage);
                        return (
                          <div
                            key={stage}
                            className={`rounded-lg border px-2.5 py-1.5 text-center font-medium ${
                              done
                                ? "border-sky-500/40 bg-sky-500/15 text-sky-200"
                                : "border-slate-800 bg-navy-950/60 text-slate-500"
                            }`}
                          >
                            {t(`portal.dash.stage.${stage}`)}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="grid grid-cols-4 gap-2 text-[10px]">
                      {TIMELINE_STEPS.map((st, idx) => {
                        const lbl = idx === 2 ? terminalLabel : st;
                        const done = idx <= activeIdx;
                        return (
                          <div
                            key={st}
                            className={`rounded-lg border px-2.5 py-1.5 text-center font-medium ${
                              done
                                ? enq.status === "declined" && idx === 2
                                  ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                                  : "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                                : "border-slate-800 bg-navy-950/60 text-slate-500"
                            }`}
                          >
                            {lbl.replace("_", " ")}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {enq.enquiry_type === "rental" && enq.status === "completed" && enq.vehicle_id && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => navigate(`/portal/cars?car=${enq.vehicle_id}`)}
                        className="inline-flex items-center gap-1 rounded-lg bg-gold-500/15 border border-gold-500/35 px-3 py-1.5 text-[11px] font-semibold text-gold-300 hover:bg-gold-500/25"
                      >
                        <RotateCw className="h-3 w-3" /> {t("portal.dash.quickRebook")}
                      </button>
                    </div>
                  )}

                  {enq.notes && (
                    <div className="rounded-lg bg-navy-950/70 px-3 py-2 text-xs text-slate-300 whitespace-pre-wrap">
                      {enq.notes}
                    </div>
                  )}

                  {(enq.admin_reply || enq.decline_reason) && (
                    <div className={`rounded-xl border px-3.5 py-2.5 text-xs ${enq.decline_reason ? "border-rose-500/40 bg-rose-500/10 text-rose-200" : "border-sky-500/40 bg-sky-500/10 text-sky-200"}`}>
                      <strong>Coordinator Reply: </strong>
                      <span>{enq.admin_reply || enq.decline_reason}</span>
                    </div>
                  )}

                  {enq.events && enq.events.length > 0 && (
                    <div className="border-t border-slate-800 pt-2.5 space-y-1 text-[11px] text-slate-400">
                      <div className="font-semibold text-slate-300">{t("portal.enquiries.timeline")}</div>
                      {enq.events.map((ev) => (
                        <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2">
                          <span>{ev.actor_label} • {ev.event_type}{ev.note ? `: ${ev.note}` : ""}</span>
                          <bdi dir="ltr" className="font-mono text-[10px]">{ev.created_at.slice(0, 16).replace("T", " ")}</bdi>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </PortalShell>
  );
}
