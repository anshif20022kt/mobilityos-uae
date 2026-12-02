import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Check, GitBranch, Play, RotateCw, ShieldAlert, ShieldCheck, Workflow, X } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { ExportCsvButton, RefreshStatusBar, usePageAutoRefresh } from "../../components/DataTableUtils";
import { useToast } from "../../components/ToastContext";
import { ApiError, apiRequest } from "../../lib/api";
import { downloadCsv } from "../../lib/validation";

export function AutomationPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const qc = useQueryClient();
  const tenant = { accessToken, companyId, branchId };
  const [sagaFeedback, setSagaFeedback] = useState<string | null>(null);

  const { showToast } = useToast();
  const { data: workflows = [], refetch: refetchWorkflows } = useQuery({
    queryKey: ["auto-workflows", companyId],
    queryFn: () => apiRequest<Array<{ id: string; code: string; name: string; trigger_event: string; n8n_workflow_id: string; requires_human_approval: boolean; last_run_at: string | null }>>("/automation/workflows", { tenant }),
    enabled: Boolean(accessToken && companyId),
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetchWorkflows(), 45000);

  const { data: executions = [] } = useQuery({
    queryKey: ["auto-executions", companyId],
    queryFn: () => apiRequest<Array<{ id: string; status: string; attempts: number; signature_verified: boolean; executed_at: string }>>("/automation/executions", { tenant }),
    enabled: Boolean(accessToken && companyId),
  });

  const { data: approvals = [] } = useQuery({
    queryKey: ["auto-approvals", companyId],
    queryFn: () => apiRequest<Array<{ id: string; request_type: string; requested_by_actor: string; amount_aed: number | null; summary: string; status: string }>>("/automation/approvals", { tenant }),
    enabled: Boolean(accessToken && companyId),
  });

  const { data: sagas = [] } = useQuery({
    queryKey: ["orchestration-sagas", companyId],
    queryFn: () => apiRequest<Array<{ id: string; saga_type: string; correlation_id: string; status: string; steps_trace: Array<{ step: string; status: string }>; created_at: string }>>("/orchestration/sagas", { tenant }),
    enabled: Boolean(accessToken && companyId),
  });

  const { data: consistency, refetch: runConsistency } = useQuery({
    queryKey: ["orchestration-consistency", companyId, branchId],
    queryFn: () => apiRequest<{ checked_records: number; fleet_contract_state_mismatches: number; invoice_payment_discrepancies: unknown[]; healthy: boolean }>("/orchestration/consistency-checks", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("audit:read")),
  });

  const triggerWf = useMutation({
    mutationFn: (id: string) =>
      apiRequest(`/automation/workflows/${id}/trigger`, {
        method: "POST",
        tenant,
        body: JSON.stringify({ payload: { triggered_from_ui: true, timestamp: new Date().toISOString() } }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["auto-executions"] });
      await qc.invalidateQueries({ queryKey: ["auto-approvals"] });
      await qc.invalidateQueries({ queryKey: ["auto-workflows"] });
    },
  });

  const retryExec = useMutation({
    mutationFn: (id: string) => apiRequest(`/automation/executions/${id}/retry`, { method: "POST", tenant }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["auto-executions"] });
    },
  });

  const decideApproval = useMutation({
    mutationFn: ({ id, decision }: { id: string; decision: "approved" | "rejected" }) =>
      apiRequest(`/automation/approvals/${id}/decide`, {
        method: "POST",
        tenant,
        body: JSON.stringify({ decision, notes: `Decided in Automation Centre (${decision})` }),
      }),
    onSuccess: async (_res, vars) => {
      await qc.invalidateQueries({ queryKey: ["auto-approvals"] });
      await qc.invalidateQueries({ queryKey: ["auto-executions"] });
      await qc.invalidateQueries({ queryKey: ["proc-pos"] });
      showToast({ variant: vars.decision === "approved" ? "success" : "info", title: `Approval ${vars.decision}` });
    },
  });

  const escalateMut = useMutation({
    mutationFn: (id: string) => apiRequest(`/automation/approvals/${id}/escalate`, { method: "POST", tenant }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["auto-approvals"] });
      setSagaFeedback("Approval escalated to Group Executive tier.");
      showToast({ variant: "warning", title: "Approval escalated", message: "Routed to Group Executive tier." });
    },
  });

  const runHrWpsSaga = useMutation({
    mutationFn: () => apiRequest<{ correlation_id: string; total_net_aed: number }>(`/orchestration/hr-to-wps?period_month=${new Date().toISOString().slice(0, 7)}`, { method: "POST", tenant }),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ["orchestration-sagas"] });
      await qc.invalidateQueries({ queryKey: ["hr-payroll"] });
      const msg = `Saga ${res.correlation_id} completed: WPS SIF prepared (AED ${res.total_net_aed.toLocaleString("en-AE")}).`;
      setSagaFeedback(msg);
      showToast({ variant: "success", title: "HR → WPS Saga completed", message: msg });
    },
    onError: (e) => {
      const msg = e instanceof ApiError ? e.message : "Saga execution failed";
      setSagaFeedback(msg);
      showToast({ variant: "error", title: "Saga failed", message: msg });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Workflow Automation & Cross-Module Orchestration</h1>
          <p className="text-xs text-slate-400">
            Transaction-safe sagas, HMAC-SHA256 n8n webhooks, approval escalation, retry/dead-letter handling & consistency checks.
          </p>
        </div>
        <RefreshStatusBar
          lastUpdated={lastUpdated}
          isRefreshing={isRefreshing}
          onRefresh={() => void triggerRefresh()}
        />
      </div>

      {sagaFeedback && (
        <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs font-mono text-emerald-300">
          {sagaFeedback}
        </div>
      )}

      {/* Cross-Module Orchestration & Consistency Panel */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Workflow className="h-4 w-4 text-sky-400" /> Cross-Module Orchestration Sagas & Reliability
          </div>
          <div className="flex flex-wrap gap-2">
            {hasPermission("hr:write") && (
              <button
                onClick={() => runHrWpsSaga.mutate()}
                disabled={runHrWpsSaga.isPending}
                className="inline-flex items-center gap-1 rounded-lg bg-gold-500 hover:bg-gold-400 px-3 py-1.5 text-xs font-semibold text-navy-950"
              >
                <Play className="h-3 w-3" /> Run HR → WPS Saga
              </button>
            )}
            {hasPermission("audit:read") && (
              <button
                onClick={() => runConsistency()}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-navy-950 px-3 py-1.5 text-xs text-sky-300 hover:bg-navy-800"
              >
                <ShieldCheck className="h-3 w-3" /> Re-check Consistency
              </button>
            )}
          </div>
        </div>

        {consistency && (
          <div className="rounded-lg border border-slate-800 bg-navy-950/70 p-3 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-300">
              Scanned <strong>{consistency.checked_records}</strong> cross-module records (Invoices, Payments, Contracts, Fleet)
            </span>
            <span className={`font-mono ${consistency.healthy ? "text-emerald-400" : "text-amber-300"}`}>
              {consistency.healthy
                ? "CONSISTENT (0 discrepancies)"
                : `${consistency.invoice_payment_discrepancies.length} invoice / ${consistency.fleet_contract_state_mismatches} fleet mismatches`}
            </span>
          </div>
        )}

        <div className="space-y-2">
          {sagas.length === 0 ? (
            <div className="text-xs text-slate-500">No cross-module sagas executed yet in this session.</div>
          ) : (
            sagas.slice(0, 6).map((s) => (
              <div key={s.id} className="rounded-lg border border-slate-800 bg-navy-950/60 p-3 text-xs">
                <div className="flex flex-wrap justify-between gap-2">
                  <span className="font-mono font-semibold text-gold-400">{s.correlation_id} • {s.saga_type}</span>
                  <span className="font-mono text-emerald-400 uppercase">{s.status}</span>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {s.steps_trace.map((st, idx) => (
                    <span key={idx} className="rounded bg-navy-900 border border-slate-800 px-2 py-0.5 text-[10px] font-mono text-slate-300">
                      {idx + 1}. {st.step} ({st.status})
                    </span>
                  ))}
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* Human Approval Queue */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-white mb-4">
          <ShieldAlert className="h-4 w-4 text-amber-400" /> Human-in-the-Loop Approval Queue ({approvals.length})
        </div>
        <div className="space-y-2.5">
          {approvals.map((a) => (
            <div key={a.id} className="rounded-lg border border-slate-800 bg-navy-950/70 p-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs">
              <div>
                <div className="font-semibold text-white">{a.summary}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">
                  Actor: {a.requested_by_actor} {a.amount_aed ? `• AED ${a.amount_aed.toLocaleString("en-AE")}` : ""}
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-2 py-0.5 text-[10px] font-mono uppercase ${
                  a.status === "approved" ? "bg-emerald-500/20 text-emerald-300" :
                  a.status === "rejected" ? "bg-rose-500/20 text-rose-300" : "bg-amber-500/20 text-amber-300"
                }`}>{a.status}</span>
                {a.status === "pending" && hasPermission("automation:approve") && (
                  <>
                    <button onClick={() => decideApproval.mutate({ id: a.id, decision: "approved" })} className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2.5 py-1 text-[10px] text-emerald-300">
                      <Check className="h-3 w-3" /> Approve
                    </button>
                    <button onClick={() => decideApproval.mutate({ id: a.id, decision: "rejected" })} className="inline-flex items-center gap-1 rounded bg-rose-500/20 px-2.5 py-1 text-[10px] text-rose-300">
                      <X className="h-3 w-3" /> Reject
                    </button>
                    <button onClick={() => escalateMut.mutate(a.id)} className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[10px] text-amber-300">
                      <ArrowUpRight className="h-3 w-3" /> Escalate
                    </button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* n8n Registered Workflows */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-white mb-4">
          <GitBranch className="h-4 w-4 text-gold-400" /> n8n Registered Workflows ({workflows.length})
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {workflows.map((w) => (
            <div key={w.id} className="rounded-lg border border-slate-800 bg-navy-950/60 p-4 flex items-center justify-between gap-3 text-xs">
              <div>
                <div className="font-mono text-gold-400 font-semibold">{w.code}</div>
                <div className="text-white font-medium mt-0.5">{w.name}</div>
                <div className="text-[11px] font-mono text-slate-400 mt-1">
                  Event: {w.trigger_event} {w.requires_human_approval ? "• Approval Gate" : ""}
                </div>
              </div>
              {hasPermission("automation:write") && (
                <button onClick={() => triggerWf.mutate(w.id)} className="inline-flex items-center gap-1 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 px-3 py-1.5 text-[11px] text-sky-300 shrink-0">
                  <Play className="h-3 w-3" /> Trigger
                </button>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Execution History */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-white">Execution History & Dead-Letter Handling ({executions.length})</h2>
          <ExportCsvButton
            disabled={executions.length === 0}
            onClick={() =>
              downloadCsv(
                "mobilityos-automation-executions.csv",
                ["Executed At", "HMAC Verified", "Attempts", "Status"],
                executions.map((ex) => [ex.executed_at, ex.signature_verified, ex.attempts, ex.status]),
              )
            }
          />
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
              <tr>
                <th className="py-2 px-3">Executed At</th>
                <th className="py-2 px-3">HMAC Signed</th>
                <th className="py-2 px-3">Attempts</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">Retry</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70 font-mono">
              {executions.map((ex) => (
                <tr key={ex.id}>
                  <td className="py-2.5 px-3 text-slate-300">{ex.executed_at.slice(0, 19).replace("T", " ")}</td>
                  <td className="py-2.5 px-3 text-emerald-400">{ex.signature_verified ? "SHA256 ✓" : "Unverified"}</td>
                  <td className="py-2.5 px-3 text-slate-300">{ex.attempts}</td>
                  <td className="py-2.5 px-3 text-sky-300 uppercase">{ex.status}</td>
                  <td className="py-2.5 px-3">
                    {hasPermission("automation:write") && (
                      <button onClick={() => retryExec.mutate(ex.id)} className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-300">
                        <RotateCw className="h-2.5 w-2.5" /> Retry
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
