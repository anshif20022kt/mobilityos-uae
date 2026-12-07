import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckSquare, Plus, Wrench, X } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { AccessRestrictedCard } from "../../components/AccessRestrictedCard";
import { ExportCsvButton, RefreshStatusBar, usePageAutoRefresh } from "../../components/DataTableUtils";
import { StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/ToastContext";
import { apiRequest } from "../../lib/api";
import { downloadCsv } from "../../lib/validation";

interface JobCard {
  id: string;
  job_number: string;
  vehicle_id: string;
  technician_name: string;
  appointment_date: string;
  issue_description: string;
  status: string;
  labor_cost_aed: string;
  parts_cost_aed: string;
  total_cost_aed: string;
  warranty_claim: boolean;
  qa_passed: boolean;
}

export function WorkshopPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const { t, isRtl } = useLanguage();
  const qc = useQueryClient();
  const tenant = { accessToken, companyId, branchId };
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState({
    vehicle_id: "",
    technician_name: "Bilal Al Zaabi",
    appointment_date: new Date().toISOString().slice(0, 10),
    issue_description: "",
    labor_hours: 3,
    labor_cost_aed: "600",
    parts_cost_aed: "1200",
    warranty_claim: false,
  });

  const { data: summary } = useQuery({
    queryKey: ["workshop-summary", companyId, branchId],
    queryFn: () => apiRequest<{
      total_jobs: number;
      in_progress: number;
      awaiting_qa: number;
      total_cost_aed: number;
      warranty_claims: number;
    }>("/workshop/summary", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("workshop:read")),
  });

  const { showToast } = useToast();
  const { data: jobs = [], refetch: refetchJobs } = useQuery({
    queryKey: ["workshop-jobs", companyId, branchId],
    queryFn: () => apiRequest<JobCard[]>("/workshop/jobs", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("workshop:read")),
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetchJobs(), 45000);

  const { data: vehicles = [] } = useQuery({
    queryKey: ["fleet-vehicles", companyId, branchId],
    queryFn: () => apiRequest<Array<{ id: string; plate_number: string; make: string; model: string }>>("/fleet/vehicles", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("fleet:read")),
  });

  const createJob = useMutation({
    mutationFn: () =>
      apiRequest("/workshop/jobs", {
        method: "POST",
        tenant,
        body: JSON.stringify({
          ...form,
          labor_cost_aed: Number(form.labor_cost_aed),
          parts_cost_aed: Number(form.parts_cost_aed),
        }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["workshop-jobs"] });
      await qc.invalidateQueries({ queryKey: ["workshop-summary"] });
      await qc.invalidateQueries({ queryKey: ["fleet-vehicles"] });
      setShowAdd(false);
      showToast({ variant: "success", title: "Workshop job card opened" });
    },
  });

  const completeQa = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/workshop/jobs/${id}`, {
        method: "PATCH",
        tenant,
        body: JSON.stringify({ status: "completed", qa_passed: true }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["workshop-jobs"] });
      await qc.invalidateQueries({ queryKey: ["workshop-summary"] });
      await qc.invalidateQueries({ queryKey: ["fleet-vehicles"] });
      showToast({ variant: "success", title: "QA inspection passed", message: "Vehicle released back to active fleet." });
    },
  });

  if (!hasPermission("workshop:read")) {
    return <AccessRestrictedCard permission="workshop:read" />;
  }

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">{t("workshop.title")}</h1>
          <p className="text-xs text-slate-400">
            {t("workshop.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshStatusBar
            lastUpdated={lastUpdated}
            isRefreshing={isRefreshing}
            onRefresh={() => void triggerRefresh()}
          />
          {hasPermission("workshop:write") && (
            <button
              onClick={() => { setForm((p) => ({ ...p, vehicle_id: vehicles[0]?.id || "" })); setShowAdd(true); }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-3.5 py-2 text-xs font-semibold text-navy-950"
            >
              <Plus className="h-3.5 w-3.5" /> {t("workshop.openBtn")}
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          { label: t("workshop.kpi.total"), val: `${summary?.total_jobs ?? 0}` },
          { label: t("workshop.kpi.inProgress"), val: `${summary?.in_progress ?? 0}` },
          { label: t("workshop.kpi.awaitingQa"), val: `${summary?.awaiting_qa ?? 0}` },
          { label: t("workshop.kpi.costing"), val: `AED ${(summary?.total_cost_aed ?? 0).toLocaleString("en-AE")}` },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-slate-800 bg-navy-900/90 p-4">
            <div className="text-xs text-slate-400">{k.label}</div>
            <div className="mt-2 text-lg font-bold text-white font-mono">
              <bdi dir="ltr">{k.val}</bdi>
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Wrench className="h-4 w-4 text-gold-400" /> {t("workshop.tableTitle")} <bdi dir="ltr">({jobs.length})</bdi>
          </div>
          <ExportCsvButton
            disabled={jobs.length === 0}
            onClick={() =>
              downloadCsv(
                "mobilityos-workshop-jobs.csv",
                ["Job #", "Technician", "Scope of Work", "Total AED", "Status", "QA Passed"],
                jobs.map((j) => [
                  j.job_number,
                  j.technician_name,
                  j.issue_description,
                  j.total_cost_aed,
                  j.status,
                  j.qa_passed,
                ]),
              )
            }
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2 px-3">{t("workshop.col.job")}</th>
                <th className="py-2 px-3">{t("workshop.col.tech")}</th>
                <th className="py-2 px-3">{t("workshop.col.scope")}</th>
                <th className="py-2 px-3">{t("workshop.col.total")}</th>
                <th className="py-2 px-3">{t("workshop.col.status")}</th>
                <th className="py-2 px-3">{t("workshop.col.qa")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {jobs.map((j) => (
                <tr key={j.id} className="hover:bg-navy-850/60">
                  <td className="py-2.5 px-3 font-mono font-semibold text-gold-400"><bdi dir="ltr">{j.job_number}</bdi></td>
                  <td className="py-2.5 px-3 text-slate-200">{j.technician_name}</td>
                  <td className="py-2.5 px-3 text-slate-300 max-w-xs truncate">{j.issue_description}</td>
                  <td className="py-2.5 px-3 font-mono text-white"><bdi dir="ltr">AED {Number(j.total_cost_aed).toLocaleString("en-AE")}</bdi></td>
                  <td className="py-2.5 px-3">
                    <StatusBadge status={j.status} />
                  </td>
                  <td className="py-2.5 px-3">
                    {j.qa_passed ? (
                      <span className="text-emerald-400 font-mono text-[11px]">{t("workshop.qaPassed")}</span>
                    ) : (
                      hasPermission("workshop:write") && (
                        <button onClick={() => completeQa.mutate(j.id)} className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-1 text-[10px] text-emerald-300">
                          <CheckSquare className="h-3 w-3" /> {t("workshop.passQa")}
                        </button>
                      )
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-navy-900 p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">{t("workshop.modal.title")}</h3>
              <button onClick={() => setShowAdd(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <form onSubmit={(e) => { e.preventDefault(); createJob.mutate(); }} className="space-y-3 text-xs">
              <select required value={form.vehicle_id} onChange={(e) => setForm({ ...form, vehicle_id: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white">
                {vehicles.map((v) => <option key={v.id} value={v.id}>{v.plate_number} — {v.make} {v.model}</option>)}
              </select>
              <input required placeholder="Technician Name" value={form.technician_name} onChange={(e) => setForm({ ...form, technician_name: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              <textarea required placeholder="Service / repair description" value={form.issue_description} onChange={(e) => setForm({ ...form, issue_description: e.target.value })} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              <div className="grid grid-cols-2 gap-2">
                <input type="number" dir="ltr" required placeholder="Labor AED" value={form.labor_cost_aed} onChange={(e) => setForm({ ...form, labor_cost_aed: e.target.value })} className="text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
                <input type="number" dir="ltr" required placeholder="Parts AED" value={form.parts_cost_aed} onChange={(e) => setForm({ ...form, parts_cost_aed: e.target.value })} className="text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
              </div>
              <button type="submit" disabled={createJob.isPending} className="w-full rounded-lg bg-gold-500 py-2.5 font-semibold text-navy-950">{t("workshop.modal.submit")}</button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
