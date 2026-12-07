import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Calculator, FileDown, FileText, ShieldCheck, Users } from "lucide-react";
import { Link } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { AccessRestrictedCard } from "../../components/AccessRestrictedCard";
import { ExportCsvButton, RefreshStatusBar, usePageAutoRefresh } from "../../components/DataTableUtils";
import { StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/ToastContext";
import { API_BASE_URL, apiRequest } from "../../lib/api";
import { downloadAuthorizedPdf, downloadCsv } from "../../lib/validation";

interface Employee {
  id: string;
  employee_code: string;
  full_name: string;
  nationality: string;
  is_emirati: boolean;
  job_title: string;
  contract_type: string;
  basic_salary_aed: string;
  allowances_aed: string;
  emirates_id_no: string;
  emirates_id_expiry: string;
  visa_expiry: string | null;
  status: string;
}

export function HrCompliancePage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const { t, isRtl } = useLanguage();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const tenant = { accessToken, companyId, branchId };
  const [tab, setTab] = useState<"employees" | "leaves" | "payroll">("employees");
  const [eosbResult, setEosbResult] = useState<{ full_name: string; years_of_service: number; estimated_gratuity_aed: number; rule_basis: string } | null>(null);

  const { data: summary } = useQuery({
    queryKey: ["hr-summary", companyId, branchId],
    queryFn: () => apiRequest<{
      total_employees: number;
      emirati_nationals: number;
      emiratisation_pct: number;
      monthly_gross_payroll_aed: number;
      pending_leave_requests: number;
      expiring_documents_45d: Array<{ employee_code: string; full_name: string; emirates_id_expiry: string; visa_expiry: string | null }>;
      compliance_disclaimer: string;
    }>("/hr/summary", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("hr:read")),
  });

  const { data: employees = [], refetch: refetchEmployees } = useQuery({
    queryKey: ["hr-employees", companyId, branchId],
    queryFn: () => apiRequest<Employee[]>("/hr/employees", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("hr:read")),
  });

  const { data: leaves = [] } = useQuery({
    queryKey: ["hr-leaves", companyId, branchId],
    queryFn: () => apiRequest<Array<{ id: string; leave_type: string; start_date: string; end_date: string; days_count: number; reason: string; status: string }>>("/hr/leaves", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("hr:read")),
  });

  const { data: payrollRuns = [] } = useQuery({
    queryKey: ["hr-payroll", companyId, branchId],
    queryFn: () => apiRequest<Array<{ id: string; period_month: string; employee_count: number; total_net_aed: number; emiratisation_pct: number; wps_validation_status: string; wps_sif_preview: string }>>("/hr/payroll-runs", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("hr:read")),
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetchEmployees(), 45000);

  const fetchEosb = async (empId: string) => {
    const res = await apiRequest<{ full_name: string; years_of_service: number; estimated_gratuity_aed: number; rule_basis: string }>(`/hr/employees/${empId}/eosb`, { tenant });
    setEosbResult(res);
  };

  const prepareWps = useMutation({
    mutationFn: () =>
      apiRequest<{
        id: string;
        period_month: string;
        duplicate_prevented?: boolean;
        message?: string;
        total_net_aed: number;
      }>("/hr/payroll-runs/prepare", {
        method: "POST",
        tenant,
        body: JSON.stringify({ period_month: new Date().toISOString().slice(0, 7) }),
      }),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ["hr-payroll"] });
      if (res.duplicate_prevented) {
        showToast({
          variant: "info",
          title: `WPS payroll already prepared for ${res.period_month}`,
          message: res.message ?? "Showing existing payroll run for this branch & period.",
        });
      } else {
        showToast({
          variant: "success",
          title: `WPS SIF file prepared (${res.period_month})`,
          message: `Total Net Payroll: AED ${Number(res.total_net_aed).toLocaleString("en-AE")}`,
        });
      }
    },
    onError: (err) => {
      showToast({
        variant: "error",
        title: "WPS preparation failed",
        message: err instanceof Error ? err.message : "Unable to prepare payroll run.",
      });
    },
  });

  const decideLeave = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: string }) =>
      apiRequest(`/hr/leaves/${id}/decide?decision=${decision}`, { method: "POST", tenant }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["hr-leaves"] });
      await qc.invalidateQueries({ queryKey: ["hr-summary"] });
    },
  });

  if (!hasPermission("hr:read")) {
    return <AccessRestrictedCard permission="hr:read" />;
  }

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">{t("hr.title")}</h1>
          <p className="text-xs text-slate-400">
            {t("hr.subtitle")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RefreshStatusBar
            lastUpdated={lastUpdated}
            isRefreshing={isRefreshing}
            onRefresh={() => void triggerRefresh()}
          />
          <Link to="/identity" className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-navy-900 px-3.5 py-2 text-xs font-medium text-sky-300 hover:bg-navy-800">
            <ShieldCheck className="h-3.5 w-3.5" /> {t("hr.rbacBtn")}
          </Link>
        </div>
      </div>

      {summary && (
        <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3.5 text-[11px] text-slate-300">
          {summary.compliance_disclaimer}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[
          { label: t("hr.kpi.workforce"), val: t("hr.kpi.workforceVal", { count: summary?.total_employees ?? 0 }), ltr: false },
          { label: t("hr.kpi.emiratisation"), val: `${summary?.emiratisation_pct ?? 0}% (${summary?.emirati_nationals ?? 0})`, ltr: true },
          { label: t("hr.kpi.payroll"), val: `AED ${(summary?.monthly_gross_payroll_aed ?? 0).toLocaleString("en-AE")}`, ltr: true },
          { label: t("hr.kpi.expiring"), val: t("hr.kpi.expiringVal", { count: summary?.expiring_documents_45d.length ?? 0 }), ltr: false },
        ].map((k) => (
          <div key={k.label} className="rounded-xl border border-slate-800 bg-navy-900/90 p-4">
            <div className="text-xs text-slate-400">{k.label}</div>
            <div className="mt-2 text-lg font-bold text-white font-mono">
              {k.ltr ? <bdi dir="ltr">{k.val}</bdi> : k.val}
            </div>
          </div>
        ))}
      </div>

      {(summary?.expiring_documents_45d.length ?? 0) > 0 && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex items-center gap-2">
          <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
          <span>
            {t("hr.expiringBanner")}{" "}
            {summary?.expiring_documents_45d.map((d, idx) => (
              <span key={d.employee_code}>
                {idx > 0 && " • "}
                {d.full_name} (<bdi dir="ltr">EID {d.emirates_id_expiry}</bdi>)
              </span>
            ))}
          </span>
        </div>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {[
          { id: "employees", label: t("hr.tab.employees") },
          { id: "leaves", label: t("hr.tab.leaves") },
          { id: "payroll", label: t("hr.tab.payroll") },
        ].map((item) => (
          <button
            key={item.id}
            onClick={() => setTab(item.id as typeof tab)}
            className={`rounded-lg px-3.5 py-2 text-xs font-medium ${tab === item.id ? "bg-navy-800 text-gold-400 border border-gold-500/30" : "text-slate-400 hover:text-white"}`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === "employees" && (
        <div className="space-y-4">
          {eosbResult && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-4 text-xs">
              <div className="font-semibold text-emerald-300">
                {t("hr.eosbHeading", {
                  name: eosbResult.full_name,
                  amount: `AED ${eosbResult.estimated_gratuity_aed.toLocaleString("en-AE")}`,
                  years: eosbResult.years_of_service,
                })}
              </div>
              <div className="text-[11px] text-slate-300 mt-1">{eosbResult.rule_basis}</div>
            </div>
          )}

          <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 overflow-x-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <Users className="h-4 w-4 text-gold-400" /> {t("hr.registry")} <bdi dir="ltr">({employees.length})</bdi>
              </div>
              <ExportCsvButton
                disabled={employees.length === 0}
                onClick={() =>
                  downloadCsv(
                    "mobilityos-employees.csv",
                    ["Code", "Full Name", "Nationality", "Job Title", "Emirates ID", "EID Expiry", "Visa Expiry", "Basic AED", "Allowances AED", "Status"],
                    employees.map((e) => [
                      e.employee_code,
                      e.full_name,
                      e.nationality,
                      e.job_title,
                      e.emirates_id_no,
                      e.emirates_id_expiry,
                      e.visa_expiry ?? "",
                      e.basic_salary_aed,
                      e.allowances_aed,
                      e.status,
                    ]),
                  )
                }
              />
            </div>
            <table className="w-full text-start text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                <tr>
                  <th className="py-2 px-3">{t("hr.col.code")}</th>
                  <th className="py-2 px-3">{t("hr.col.employee")}</th>
                  <th className="py-2 px-3">{t("hr.col.nationality")}</th>
                  <th className="py-2 px-3">{t("hr.col.eidExp")}</th>
                  <th className="py-2 px-3">{t("hr.col.visaExp")}</th>
                  <th className="py-2 px-3">{t("hr.col.gross")}</th>
                  <th className="py-2 px-3">{t("hr.col.eosb")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {employees.map((e) => (
                  <tr key={e.id}>
                    <td className="py-2.5 px-3 font-mono text-gold-400"><bdi dir="ltr">{e.employee_code}</bdi></td>
                    <td className="py-2.5 px-3">
                      <div className="font-medium text-white">{e.full_name}</div>
                      <div className="text-[11px] text-slate-400">{e.job_title}</div>
                      <div className="text-[10px] font-mono text-slate-500"><bdi dir="ltr">{e.emirates_id_no}</bdi></div>
                    </td>
                    <td className="py-2.5 px-3">
                      <span className={`rounded px-2 py-0.5 text-[10px] ${e.is_emirati ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-300"}`}>
                        {e.nationality}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-mono text-slate-300"><bdi dir="ltr">{e.emirates_id_expiry}</bdi></td>
                    <td className="py-2.5 px-3 font-mono text-slate-400">
                      {e.visa_expiry ? <bdi dir="ltr">{e.visa_expiry}</bdi> : t("hr.uaeNational")}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-white">
                      <bdi dir="ltr">AED {(Number(e.basic_salary_aed) + Number(e.allowances_aed)).toLocaleString("en-AE")}</bdi>
                    </td>
                    <td className="py-2.5 px-3">
                      <button onClick={() => fetchEosb(e.id)} className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[10px] text-sky-300 hover:bg-navy-800">
                        <Calculator className="h-3 w-3" /> {t("hr.calcEosb")}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "leaves" && (
        <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
          <h2 className="text-sm font-semibold text-white mb-3">
            {t("hr.leavesTitle")} <bdi dir="ltr">({leaves.length})</bdi>
          </h2>
          <div className="space-y-2.5">
            {leaves.map((l) => (
              <div key={l.id} className="rounded-lg border border-slate-800 bg-navy-950/60 p-3 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-semibold text-white capitalize">{l.leave_type} • <bdi dir="ltr">{l.days_count}</bdi></div>
                  <div className="text-[11px] text-slate-400"><bdi dir="ltr">{l.start_date} → {l.end_date}</bdi> • {l.reason}</div>
                </div>
                <div className="flex items-center gap-2">
                  <StatusBadge status={l.status} />
                  {l.status === "pending" && hasPermission("hr:write") && (
                    <>
                      <button onClick={() => decideLeave.mutate({ id: l.id, decision: "approved" })} className="rounded bg-emerald-500/20 px-2 py-1 text-[10px] text-emerald-300">{t("hr.approve")}</button>
                      <button onClick={() => decideLeave.mutate({ id: l.id, decision: "rejected" })} className="rounded bg-rose-500/20 px-2 py-1 text-[10px] text-rose-300">{t("hr.reject")}</button>
                    </>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "payroll" && (
        <div className="space-y-4">
          {hasPermission("hr:write") && (
            <button onClick={() => prepareWps.mutate()} className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-4 py-2 text-xs font-semibold text-navy-950">
              <FileText className="h-3.5 w-3.5" /> {t("hr.prepareWps")}
            </button>
          )}
          {payrollRuns.map((pr) => (
            <div key={pr.id} className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-white">
                  {t("hr.payrollPeriod", { period: pr.period_month, count: pr.employee_count })}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-gold-400"><bdi dir="ltr">AED {pr.total_net_aed.toLocaleString("en-AE")}</bdi></span>
                  <StatusBadge status={pr.wps_validation_status} />
                  <button
                    type="button"
                    onClick={() =>
                      void downloadAuthorizedPdf(
                        API_BASE_URL,
                        `/hr/payroll-runs/${pr.id}/pdf`,
                        `WPS-${pr.period_month}.pdf`,
                        tenant,
                      ).then(() =>
                        showToast({ variant: "success", title: `Exported WPS-${pr.period_month}.pdf` }),
                      ).catch((err) =>
                        showToast({
                          variant: "error",
                          title: "PDF export failed",
                          message: err instanceof Error ? err.message : "Permission or network error",
                        }),
                      )
                    }
                    className="inline-flex items-center gap-1 rounded border border-slate-700 bg-navy-950 px-2.5 py-1 text-[10px] text-gold-300 hover:bg-navy-800"
                  >
                    <FileDown className="h-3 w-3" /> {t("hr.exportPdf")}
                  </button>
                </div>
              </div>
              <pre dir="ltr" className="rounded-lg bg-navy-950 border border-slate-800 p-3 text-[11px] font-mono text-emerald-300 overflow-x-auto">
                {pr.wps_sif_preview}
              </pre>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
