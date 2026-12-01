import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, GitBranch, Play, RotateCw, ShieldAlert, X } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { apiRequest } from "../../lib/api";

export function AutomationPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const qc = useQueryClient();
  const tenant = { accessToken, companyId, branchId };

  const { data: workflows = [] } = useQuery({
    queryKey: ["auto-workflows", companyId],
    queryFn: () => apiRequest<Array<{ id: string; code: string; name: string; trigger_event: string; n8n_workflow_id: string; requires_human_approval: boolean; last_run_at: string | null }>>("/automation/workflows", { tenant }),
    enabled: Boolean(accessToken && companyId),
  });

  const { data: executions = [] } = useQuery({
    queryKey: ["auto-executions", companyId],
    queryFn: () => apiRequest<Array<{ id: string; status: string; attempts: number; signature_verified: boolean; executed_at: string; trigger_payload: Record<string, unknown> }>>("/automation/executions", { tenant }),
    enabled: Boolean(accessToken && companyId),
  });

  const { data: approvals = [] } = useQuery({
    queryKey: ["auto-approvals", companyId],
    queryFn: () => apiRequest<Array<{ id: string; request_type: string; requested_by_actor: string; amount_aed: number | null; summary: string; status: string }>>("/automation/approvals", { tenant }),
    enabled: Boolean(accessToken && companyId),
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
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["auto-approvals"] });
      await qc.invalidateQueries({ queryKey: ["auto-executions"] });
      await qc.invalidateQueries({ queryKey: ["proc-pos"] });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white">Workflow Automation Centre (n8n & Approvals)</h1>
        <p className="text-xs text-slate-400">
          HMAC-SHA256 signed n8n webhooks, retry/dead-letter handling, and human-in-the-loop approval queues.
        </p>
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
              <div className="flex items-center gap-2">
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
        <h2 className="text-sm font-semibold text-white mb-3">Execution History & Dead-Letter Handling ({executions.length})</h2>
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
