import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Cpu, PlugZap, RefreshCw, Send, ShieldCheck } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { ApiError, apiRequest } from "../../lib/api";

interface AgentSpec {
  agent_id: string;
  name: string;
  purpose: string;
  required_permission: string;
  caller_authorized: boolean;
  tools: string[];
  requires_approval_on_action: boolean;
}

interface AgentRun {
  id: string;
  agent_name: string;
  prompt: string;
  response_text: string;
  tools_invoked: string[];
  citations: Array<{ source_id: string; title: string; similarity: number }>;
  confidence_score: number;
  status: string;
  duration_ms: number;
}

export function AiAgentsPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const qc = useQueryClient();
  const tenant = { accessToken, companyId, branchId };
  const [tab, setTab] = useState<"agents" | "ml" | "integrations">("agents");
  const [selectedAgent, setSelectedAgent] = useState("executive_intelligence");
  const [prompt, setPrompt] = useState("Summarize overdue invoices, fleet utilization, and UAE VAT compliance risks.");
  const [proposeAction, setProposeAction] = useState(true);
  const [invokeErr, setInvokeErr] = useState<string | null>(null);

  const { data: agents = [] } = useQuery({
    queryKey: ["ai-agents-catalog", companyId],
    queryFn: () => apiRequest<AgentSpec[]>("/ai/agents", { tenant }),
    enabled: Boolean(accessToken && companyId),
  });

  const { data: runs = [] } = useQuery({
    queryKey: ["ai-agent-runs", companyId],
    queryFn: () => apiRequest<AgentRun[]>("/ai/runs", { tenant }),
    enabled: Boolean(accessToken && companyId),
  });

  const { data: mlSuite } = useQuery({
    queryKey: ["ai-ml-suite", companyId, branchId],
    queryFn: () => apiRequest<{
      provenance_notice: string;
      evaluation_metrics: Record<string, string | number>;
      maintenance_risk: Array<{ plate_number: string; make_model: string; odometer_km: number; risk_score_pct: number; band: string }>;
      customer_segmentation: Array<{ customer: string; ltv_aed: number; churn_risk: number; ml_cluster: string }>;
      invoice_anomalies: Array<{ invoice_number: string; total_aed: number; is_anomaly: boolean }>;
    }>("/ai/ml-models", { tenant }),
    enabled: Boolean(accessToken && companyId && tab === "ml"),
  });

  const { data: connectors = [] } = useQuery({
    queryKey: ["integrations-connectors", companyId],
    queryFn: () => apiRequest<Array<{ id: string; provider: string; display_name: string; auth_mode: string; status: string; last_health_check_at: string | null }>>("/integrations/connectors", { tenant }),
    enabled: Boolean(accessToken && companyId && tab === "integrations"),
  });

  const { data: syncLogs = [] } = useQuery({
    queryKey: ["integrations-logs", companyId],
    queryFn: () => apiRequest<Array<{ id: string; entity_type: string; status: string; message: string; created_at: string }>>("/integrations/logs", { tenant }),
    enabled: Boolean(accessToken && companyId && tab === "integrations"),
  });

  const invokeMut = useMutation({
    mutationFn: () =>
      apiRequest("/ai/agents/invoke", {
        method: "POST",
        tenant,
        body: JSON.stringify({ agent_id: selectedAgent, prompt, propose_approval_action: proposeAction }),
      }),
    onSuccess: async () => {
      setInvokeErr(null);
      await qc.invalidateQueries({ queryKey: ["ai-agent-runs"] });
      await qc.invalidateQueries({ queryKey: ["auto-approvals"] });
    },
    onError: (e) => setInvokeErr(e instanceof ApiError ? e.message : "Agent execution denied or failed"),
  });

  const healthCheckMut = useMutation({
    mutationFn: (id: string) => apiRequest(`/integrations/connectors/${id}/health-check`, { method: "POST", tenant }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["integrations-connectors"] });
      await qc.invalidateQueries({ queryKey: ["integrations-logs"] });
    },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">AI Business Intelligence, Agents & Integrations</h1>
          <p className="text-xs text-slate-400">
            6 LangGraph agents with permission-controlled FastAPI tools, RAG citations, Scikit-learn ML & SAP/Odoo connectors.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {[
          { id: "agents", label: "6 LangGraph AI Agents", icon: Bot },
          { id: "ml", label: "Predictive ML Models", icon: Cpu },
          { id: "integrations", label: "SAP, Odoo & Enterprise Hub", icon: PlugZap },
        ].map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              onClick={() => setTab(t.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium ${
                tab === t.id ? "bg-navy-800 text-gold-400 border border-gold-500/30" : "text-slate-400 hover:text-white"
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {t.label}
            </button>
          );
        })}
      </div>

      {tab === "agents" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {agents.map((a) => (
              <button
                key={a.agent_id}
                type="button"
                onClick={() => setSelectedAgent(a.agent_id)}
                className={`text-left rounded-xl border p-4 transition-colors ${
                  selectedAgent === a.agent_id
                    ? "border-gold-500/60 bg-gold-500/10"
                    : "border-slate-800 bg-navy-900/80 hover:border-slate-700"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">{a.name}</span>
                  <span className={`rounded px-1.5 py-0.5 text-[9px] font-mono ${a.caller_authorized ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>
                    {a.caller_authorized ? "Authorized" : `Needs ${a.required_permission}`}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400 leading-relaxed">{a.purpose}</p>
                <div className="mt-2 flex flex-wrap gap-1">
                  {a.tools.map((t) => (
                    <span key={t} className="rounded bg-navy-950 px-1.5 py-0.5 text-[9px] font-mono text-sky-300">{t}</span>
                  ))}
                </div>
              </button>
            ))}
          </div>

          {hasPermission("ai:execute") && (
            <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                Controlled Agent Execution Console (Zero Raw DB Access • Human Approval Enforced)
              </div>
              {invokeErr && <div className="rounded bg-rose-500/10 border border-rose-500/30 p-2.5 text-xs text-rose-300">{invokeErr}</div>}
              <textarea
                rows={2}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3.5 py-2.5 text-xs text-white"
              />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input type="checkbox" checked={proposeAction} onChange={(e) => setProposeAction(e.target.checked)} />
                  Queue human-approval action when recommendations are generated
                </label>
                <button
                  onClick={() => invokeMut.mutate()}
                  disabled={invokeMut.isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-4 py-2 text-xs font-semibold text-navy-950"
                >
                  <Send className="h-3.5 w-3.5" /> {invokeMut.isPending ? "Running LangGraph..." : "Execute Agent"}
                </button>
              </div>
            </div>
          )}

          {/* Execution Audit History */}
          <div className="space-y-3">
            {runs.map((r) => (
              <div key={r.id} className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-gold-400">{r.agent_name}</span>
                  <span className="font-mono text-slate-400">
                    Conf: {r.confidence_score}% • {r.duration_ms}ms • Status: <strong className="text-sky-300">{r.status}</strong>
                  </span>
                </div>
                <div className="text-xs text-slate-300 italic">Prompt: "{r.prompt}"</div>
                <pre className="rounded-lg bg-navy-950 border border-slate-800 p-3 text-xs text-slate-100 whitespace-pre-wrap font-sans">
                  {r.response_text}
                </pre>
                {r.citations.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {r.citations.map((c) => (
                      <span key={c.source_id} className="rounded bg-emerald-500/10 border border-emerald-500/25 px-2 py-0.5 text-[10px] font-mono text-emerald-300">
                        RAG: {c.source_id} ({c.similarity})
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "ml" && mlSuite && (
        <div className="space-y-6">
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-xs text-amber-200">
            {mlSuite.provenance_notice}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
              <h3 className="text-sm font-semibold text-white mb-3">Fleet Maintenance Risk (RandomForest)</h3>
              <div className="space-y-2 text-xs">
                {mlSuite.maintenance_risk.map((m) => (
                  <div key={m.plate_number} className="flex justify-between rounded bg-navy-950 p-2.5 border border-slate-800">
                    <span><strong className="font-mono text-gold-400">{m.plate_number}</strong> • {m.make_model} ({m.odometer_km.toLocaleString()} km)</span>
                    <span className={`font-mono ${m.band === "high" ? "text-rose-400" : "text-emerald-400"}`}>{m.risk_score_pct}% ({m.band})</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
              <h3 className="text-sm font-semibold text-white mb-3">Customer KMeans Clustering & Invoice Anomalies</h3>
              <div className="space-y-2 text-xs">
                {mlSuite.customer_segmentation.map((cs) => (
                  <div key={cs.customer} className="flex justify-between rounded bg-navy-950 p-2.5 border border-slate-800">
                    <span className="truncate">{cs.customer}</span>
                    <span className="font-mono text-sky-300 shrink-0">{cs.ml_cluster} • LTV AED {cs.ltv_aed.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "integrations" && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {connectors.map((c) => (
              <div key={c.id} className="rounded-xl border border-slate-800 bg-navy-900/90 p-4 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-mono text-gold-400 uppercase font-semibold">{c.provider}</div>
                  <div className="text-sm font-semibold text-white">{c.display_name}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">Auth: {c.auth_mode} • Status: {c.status}</div>
                </div>
                {hasPermission("integrations:write") && (
                  <button onClick={() => healthCheckMut.mutate(c.id)} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-navy-950 px-3 py-1.5 text-[11px] text-sky-300 hover:bg-navy-800">
                    <RefreshCw className="h-3 w-3" /> Health Check
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
            <h3 className="text-sm font-semibold text-white mb-3">Integration Synchronization Logs ({syncLogs.length})</h3>
            <div className="space-y-2 text-xs">
              {syncLogs.map((l) => (
                <div key={l.id} className="rounded-lg border border-slate-800 bg-navy-950/70 p-2.5 flex justify-between gap-3">
                  <span className="text-slate-200">{l.message}</span>
                  <span className="font-mono text-[10px] uppercase text-amber-300 shrink-0">{l.status}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
