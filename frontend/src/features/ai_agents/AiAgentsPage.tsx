import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, Cpu, Loader2, PlugZap, RefreshCw, RotateCw, Send, ShieldCheck, Sparkles } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { AccessRestrictedCard } from "../../components/AccessRestrictedCard";
import { ExportCsvButton } from "../../components/DataTableUtils";
import { StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/ToastContext";
import { ApiError, apiRequest } from "../../lib/api";
import { downloadCsv } from "../../lib/validation";
import {
  AGENT_PROMPT_PRESETS,
  AgentResponseCard,
  DEFAULT_AGENT_PROMPTS,
} from "./AgentResponseCard";

interface AgentSpec {
  agent_id: string;
  name: string;
  purpose: string;
  required_permission: string;
  caller_authorized: boolean;
  tools: string[];
}

interface AgentRun {
  id: string;
  agent_name: string;
  prompt: string;
  response_text: string;
  citations: Array<{ source_id: string; title: string; similarity: number }>;
  confidence_score: number;
  status: string;
  duration_ms: number;
}

interface SuiteOutput {
  suite_id: string;
  title: string;
  confidence_score: number;
  metrics: Record<string, unknown>;
  recommendations: string[];
  citations: Array<{ source_id: string; similarity: number }>;
}

export function AiAgentsPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const { t, isRtl } = useLanguage();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const tenant = { accessToken, companyId, branchId };
  const [tab, setTab] = useState<"agents" | "intel" | "ml" | "integrations">("agents");
  const [selectedAgent, setSelectedAgent] = useState("executive_intelligence");
  const [prompt, setPrompt] = useState("Summarize overdue invoices, fleet utilization, and UAE VAT compliance risks.");
  const [proposeAction, setProposeAction] = useState(true);
  const [invokeErr, setInvokeErr] = useState<string | null>(null);
  const [suiteOut, setSuiteOut] = useState<SuiteOutput | null>(null);
  const [copilotQ, setCopilotQ] = useState("How many overdue rentals and expiring Mulkiya in 30 days?");
  const [copilotAns, setCopilotAns] = useState<{ answer: string; citations: string[]; source_label: string } | null>(null);

  const presetPrompts = AGENT_PROMPT_PRESETS[selectedAgent] ?? DEFAULT_AGENT_PROMPTS;

  const { data: agents = [] } = useQuery({
    queryKey: ["ai-agents-catalog", companyId],
    queryFn: () => apiRequest<AgentSpec[]>("/ai/agents", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("ai:read")),
  });

  const { data: runs = [] } = useQuery({
    queryKey: ["ai-agent-runs", companyId],
    queryFn: () => apiRequest<AgentRun[]>("/ai/runs", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("ai:read")),
  });

  const { data: suites = [] } = useQuery({
    queryKey: ["ai-intel-suites", companyId],
    queryFn: () => apiRequest<Array<{ suite_id: string; title: string; description: string; authorized: boolean }>>("/ai/intelligence-suites", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("ai:read") && tab === "intel"),
  });

  const { data: mlSuite } = useQuery({
    queryKey: ["ai-ml-suite", companyId, branchId],
    queryFn: () => apiRequest<{
      provenance_notice: string;
      maintenance_risk: Array<{ plate_number: string; make_model: string; odometer_km: number; risk_score_pct: number; band: string }>;
      customer_segmentation: Array<{ customer: string; ltv_aed: number; churn_risk: number; ml_cluster: string }>;
    }>("/ai/ml-models", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("ai:read") && tab === "ml"),
  });

  const { data: pricingSuggestions = [] } = useQuery({
    queryKey: ["ai-pricing-suggestions", companyId, branchId],
    queryFn: () =>
      apiRequest<
        Array<{
          vehicle_id: string;
          plate_number: string;
          make_model: string;
          current_daily_rate_aed: number;
          suggested_daily_rate_aed: number;
          delta_pct: number;
          label: string;
          reasons: string[];
        }>
      >("/ai/pricing-suggestions", { tenant }),
    enabled: Boolean(
      accessToken &&
        companyId &&
        hasPermission("ai:read") &&
        (hasPermission("rentals:read") || hasPermission("fleet:read")) &&
        tab === "ml",
    ),
  });

  const { data: predMaint = [] } = useQuery({
    queryKey: ["ai-pred-maint", companyId, branchId],
    queryFn: () =>
      apiRequest<
        Array<{
          vehicle_id: string;
          plate_number: string;
          make_model: string;
          risk_score_pct: number;
          band: string;
          model_label: string;
          reasons: string[];
        }>
      >("/ai/predictive-maintenance", { tenant }),
    enabled: Boolean(
      accessToken &&
        companyId &&
        hasPermission("ai:read") &&
        (hasPermission("fleet:read") || hasPermission("workshop:read")) &&
        tab === "ml",
    ),
  });

  const { data: connectors = [] } = useQuery({
    queryKey: ["integrations-connectors", companyId],
    queryFn: () => apiRequest<Array<{ id: string; provider: string; display_name: string; auth_mode: string; status: string }>>("/integrations/connectors", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("integrations:read") && tab === "integrations"),
  });

  const { data: syncQueue = [] } = useQuery({
    queryKey: ["integrations-sync-queue", companyId],
    queryFn: () => apiRequest<Array<{ id: string; provider: string; entity_type: string; entity_id: string; status: string; attempts: number; last_error: string | null }>>("/integrations/sync-queue", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("integrations:read") && tab === "integrations"),
  });

  const { data: syncLogs = [] } = useQuery({
    queryKey: ["integrations-logs", companyId],
    queryFn: () => apiRequest<Array<{ id: string; status: string; message: string }>>("/integrations/logs", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("integrations:read") && tab === "integrations"),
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

  const runSuiteMut = useMutation({
    mutationFn: (suiteId: string) => apiRequest<SuiteOutput>(`/ai/intelligence-suites/${suiteId}`, { method: "POST", tenant }),
    onSuccess: (res) => setSuiteOut(res),
  });

  const healthCheckMut = useMutation({
    mutationFn: (id: string) => apiRequest(`/integrations/connectors/${id}/health-check`, { method: "POST", tenant }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["integrations-connectors"] });
      await qc.invalidateQueries({ queryKey: ["integrations-logs"] });
    },
  });

  const retrySyncMut = useMutation({
    mutationFn: (id: string) => apiRequest(`/integrations/sync-queue/${id}/retry`, { method: "POST", tenant }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["integrations-sync-queue"] });
    },
  });

  const copilotMut = useMutation({
    mutationFn: () =>
      apiRequest<{ answer: string; citations: string[]; source_label: string }>("/ai/copilot", {
        method: "POST",
        tenant,
        body: JSON.stringify({ question: copilotQ }),
      }),
    onSuccess: (res) => setCopilotAns(res),
    onError: (err) =>
      showToast({
        variant: "error",
        title: "Copilot request failed",
        message: err instanceof ApiError ? err.message : "Permission or API error",
      }),
  });

  const draftJobsMut = useMutation({
    mutationFn: () =>
      apiRequest<{ drafted_count: number; status: string }>("/ai/predictive-maintenance/draft-jobs", {
        method: "POST",
        tenant,
        body: JSON.stringify({}),
      }),
    onSuccess: async (res) => {
      await qc.invalidateQueries({ queryKey: ["auto-approvals"] });
      showToast({
        variant: "success",
        title: "Draft Job Cards Queued",
        message: `${res.drafted_count} approval request(s) queued for Workshop Manager sign-off.`,
      });
    },
    onError: (err) =>
      showToast({
        variant: "error",
        title: "Drafting failed",
        message: err instanceof ApiError ? err.message : "Requires workshop:write & ai:execute",
      }),
  });

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white">{t("ai.title")}</h1>
        <p className="text-xs text-slate-400">
          {t("ai.subtitle")}
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {[
          { id: "agents", label: t("ai.tab.agents"), icon: Bot },
          { id: "intel", label: t("ai.tab.intel"), icon: Sparkles },
          { id: "ml", label: t("ai.tab.ml"), icon: Cpu },
          { id: "integrations", label: t("ai.tab.integrations"), icon: PlugZap },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-medium ${
                tab === item.id ? "bg-navy-800 text-gold-400 border border-gold-500/30" : "text-slate-400 hover:text-white"
              }`}
            >
              <Icon className="h-3.5 w-3.5" /> {item.label}
            </button>
          );
        })}
      </div>

      {!hasPermission("ai:read") && tab !== "integrations" && (
        <AccessRestrictedCard permission="ai:read" />
      )}

      {tab === "agents" && hasPermission("ai:read") && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {agents.map((a) => (
              <button
                key={a.agent_id}
                type="button"
                onClick={() => setSelectedAgent(a.agent_id)}
                className={`text-start rounded-xl border p-4 transition-colors ${
                  selectedAgent === a.agent_id ? "border-gold-500/60 bg-gold-500/10" : "border-slate-800 bg-navy-900/80"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-white">{a.name}</span>
                  <span className={`rounded px-1.5 py-0.5 text-[9px] font-mono ${a.caller_authorized ? "bg-emerald-500/15 text-emerald-300" : "bg-rose-500/15 text-rose-300"}`}>
                    {a.caller_authorized ? t("ai.authorized") : t("ai.needsPerm", { perm: a.required_permission })}
                  </span>
                </div>
                <p className="mt-1.5 text-[11px] text-slate-400">{a.purpose}</p>
              </button>
            ))}
          </div>

          {hasPermission("ai:execute") && (
            <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                <ShieldCheck className="h-4 w-4 text-emerald-400" /> {t("ai.consoleTitle")}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] text-slate-400 me-1">{t("ai.examplePrompts")}</span>
                {presetPrompts.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    onClick={() => setPrompt(chip)}
                    className="rounded-full border border-slate-700 bg-navy-950 px-2.5 py-1 text-[11px] text-slate-300 hover:border-gold-500/50 hover:text-gold-300 transition-colors text-start"
                  >
                    {chip}
                  </button>
                ))}
              </div>
              {invokeErr && <div className="rounded bg-rose-500/10 p-2.5 text-xs text-rose-300">{invokeErr}</div>}
              <textarea rows={2} value={prompt} onChange={(e) => setPrompt(e.target.value)} className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3.5 py-2.5 text-xs text-white" />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <label className="flex items-center gap-2 text-xs text-slate-300">
                  <input type="checkbox" checked={proposeAction} onChange={(e) => setProposeAction(e.target.checked)} />
                  {t("ai.queueApproval")}
                </label>
                <button
                  onClick={() => {
                    setInvokeErr(null);
                    invokeMut.mutate(undefined, {
                      onSuccess: () => showToast({ variant: "success", title: "AI agent analysis completed" }),
                      onError: (err) =>
                        showToast({
                          variant: "error",
                          title: "Agent execution failed",
                          message: err instanceof ApiError ? err.message : "Permission or API error",
                        }),
                    });
                  }}
                  disabled={invokeMut.isPending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-4 py-2 text-xs font-semibold text-navy-950 disabled:opacity-60"
                >
                  {invokeMut.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5 rtl:rotate-180" />}
                  {invokeMut.isPending ? t("ai.running") : t("ai.execute")}
                </button>
              </div>
            </div>
          )}

          {invokeMut.isPending && (
            <div className="rounded-xl border border-gold-500/30 bg-gold-500/5 p-4 flex items-center gap-3 text-xs text-gold-200">
              <Loader2 className="h-4 w-4 animate-spin text-gold-400" />
              {t("ai.loadingAgents")}
            </div>
          )}

          {/* Admin Fleet Copilot Q&A */}
          {hasPermission("ai:execute") && (
            <div className="rounded-xl border border-sky-500/30 bg-navy-900/90 p-5 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-sky-400" /> {t("ai.copilot.title")}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">{t("ai.copilot.subtitle")}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  value={copilotQ}
                  onChange={(e) => setCopilotQ(e.target.value)}
                  placeholder={t("ai.copilot.placeholder")}
                  className="flex-1 min-w-[240px] rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white"
                />
                <button
                  type="button"
                  disabled={copilotMut.isPending || !copilotQ.trim()}
                  onClick={() => copilotMut.mutate()}
                  className="rounded-lg bg-sky-500 px-4 py-2 text-xs font-semibold text-navy-950 hover:bg-sky-400 disabled:opacity-50"
                >
                  {t("ai.copilot.askBtn")}
                </button>
              </div>
              {copilotAns && (
                <div className="rounded-lg border border-slate-800 bg-navy-950 p-3.5 text-xs space-y-1.5">
                  <div className="flex justify-between text-[10px] font-mono text-sky-300">
                    <span>{copilotAns.source_label}</span>
                    <span>Citations: {copilotAns.citations.join(", ")}</span>
                  </div>
                  <div className="whitespace-pre-line text-slate-200">{copilotAns.answer}</div>
                </div>
              )}
            </div>
          )}

          <div className="space-y-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-semibold text-white">{t("ai.runHistory")} <bdi dir="ltr">({runs.length})</bdi></span>
              <span>{t("ai.runHistoryHint")}</span>
            </div>
            {runs.length === 0 ? (
              <div className="rounded-xl border border-dashed border-slate-800 bg-navy-900/60 p-6 text-center text-xs text-slate-400">
                {t("ai.emptyRuns")}
              </div>
            ) : (
              runs.map((r) => <AgentResponseCard key={r.id} run={r} />)
            )}
          </div>
        </div>
      )}

      {tab === "intel" && hasPermission("ai:read") && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {suites.map((s) => (
              <div key={s.suite_id} className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 flex flex-col justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-white">{s.title}</div>
                  <p className="mt-1 text-xs text-slate-400">{s.description}</p>
                </div>
                {hasPermission("ai:execute") && s.authorized && (
                  <button onClick={() => runSuiteMut.mutate(s.suite_id)} className="self-start rounded-lg bg-gold-500 hover:bg-gold-400 px-3.5 py-1.5 text-xs font-semibold text-navy-950">
                    {t("ai.generateBrief")}
                  </button>
                )}
              </div>
            ))}
          </div>

          {suiteOut && (
            <div className="rounded-xl border border-gold-500/35 bg-navy-900/95 p-5 space-y-3 text-xs">
              <div className="flex justify-between items-center">
                <span className="text-sm font-bold text-gold-400">{suiteOut.title}</span>
                <span className="font-mono text-emerald-300"><bdi dir="ltr">{suiteOut.confidence_score}%</bdi></span>
              </div>
              <div dir="ltr" className="rounded-lg bg-navy-950 border border-slate-800 p-3 font-mono text-sky-300 text-start">
                Metrics: {JSON.stringify(suiteOut.metrics)}
              </div>
              <ul className="list-disc list-inside space-y-1 text-slate-200">
                {suiteOut.recommendations.map((rec) => <li key={rec}>{rec}</li>)}
              </ul>
            </div>
          )}
        </div>
      )}

      {tab === "ml" && hasPermission("ai:read") && mlSuite && (
        <div className="space-y-6">
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-xs text-amber-200">{mlSuite.provenance_notice}</div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-2 text-xs">
              <h3 className="text-sm font-semibold text-white mb-2">Fleet Maintenance Risk (RandomForest)</h3>
              {mlSuite.maintenance_risk.map((m) => (
                <div key={m.plate_number} className="flex justify-between rounded bg-navy-950 p-2.5 border border-slate-800">
                  <span><strong className="font-mono text-gold-400"><bdi dir="ltr">{m.plate_number}</bdi></strong> • {m.make_model}</span>
                  <span className={`font-mono ${m.band === "high" ? "text-rose-400" : "text-emerald-400"}`}><bdi dir="ltr">{m.risk_score_pct}% ({m.band})</bdi></span>
                </div>
              ))}
            </div>
            <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-2 text-xs">
              <h3 className="text-sm font-semibold text-white mb-2">Customer KMeans Clustering</h3>
              {mlSuite.customer_segmentation.map((cs) => (
                <div key={cs.customer} className="flex justify-between rounded bg-navy-950 p-2.5 border border-slate-800">
                  <span className="truncate">{cs.customer}</span>
                  <span className="font-mono text-sky-300 shrink-0"><bdi dir="ltr">{cs.ml_cluster} • AED {cs.ltv_aed.toLocaleString()}</bdi></span>
                </div>
              ))}
            </div>
          </div>

          {/* Predictive Maintenance Draft Queue + Dynamic Pricing Suggestions */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">Predictive Maintenance & Draft Job Queue</h3>
                {hasPermission("ai:execute") && hasPermission("workshop:write") && (
                  <button
                    type="button"
                    disabled={draftJobsMut.isPending}
                    onClick={() => draftJobsMut.mutate()}
                    className="rounded-lg bg-gold-500 px-3 py-1.5 text-[11px] font-semibold text-navy-950 hover:bg-gold-400 disabled:opacity-50"
                  >
                    {t("ai.predMaint.draftBtn")}
                  </button>
                )}
              </div>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {(Array.isArray(predMaint) ? predMaint : []).slice(0, 6).map((pm) => (
                  <div key={pm.vehicle_id} className="rounded-lg border border-slate-800 bg-navy-950 p-2.5 space-y-1">
                    <div className="flex justify-between">
                      <span className="font-semibold text-white">
                        <bdi dir="ltr">{pm.plate_number}</bdi> • {pm.make_model}
                      </span>
                      <span className={`font-mono ${pm.band === "high" ? "text-rose-400" : "text-emerald-400"}`}>
                        <bdi dir="ltr">{pm.risk_score_pct}% ({pm.band})</bdi>
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">{pm.reasons.join(" • ")}</div>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-3 text-xs">
              <h3 className="text-sm font-semibold text-white">{t("ai.pricing.title")}</h3>
              <div className="space-y-2 max-h-72 overflow-y-auto">
                {(Array.isArray(pricingSuggestions) ? pricingSuggestions : []).slice(0, 6).map((ps) => (
                  <div key={ps.vehicle_id} className="rounded-lg border border-slate-800 bg-navy-950 p-2.5 space-y-1">
                    <div className="flex justify-between">
                      <span className="font-semibold text-white">
                        <bdi dir="ltr">{ps.plate_number}</bdi> • {ps.make_model}
                      </span>
                      <span className="font-mono text-gold-300">
                        <bdi dir="ltr">AED {ps.current_daily_rate_aed} → AED {ps.suggested_daily_rate_aed} ({ps.delta_pct >= 0 ? `+${ps.delta_pct}` : ps.delta_pct}%)</bdi>
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400">{ps.reasons.join(" • ")}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {tab === "integrations" && !hasPermission("integrations:read") && (
        <AccessRestrictedCard permission="integrations:read" />
      )}

      {tab === "integrations" && hasPermission("integrations:read") && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {connectors.map((c) => (
              <div key={c.id} className="rounded-xl border border-slate-800 bg-navy-900/90 p-4 flex items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-mono text-gold-400 uppercase font-semibold">{c.provider}</div>
                  <div className="text-sm font-semibold text-white">{c.display_name}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5"><bdi dir="ltr">{c.auth_mode}</bdi> • <StatusBadge status={c.status} /></div>
                </div>
                {hasPermission("integrations:write") && (
                  <button onClick={() => healthCheckMut.mutate(c.id)} className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-navy-950 px-3 py-1.5 text-[11px] text-sky-300">
                    <RefreshCw className="h-3 w-3" /> {t("ai.healthCheck")}
                  </button>
                )}
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
              <h3 className="text-sm font-semibold text-white">{t("ai.syncQueueTitle")} <bdi dir="ltr">({syncQueue.length})</bdi></h3>
              <ExportCsvButton
                disabled={syncQueue.length === 0}
                onClick={() =>
                  downloadCsv(
                    "mobilityos-erp-sync-queue.csv",
                    ["Provider", "Entity Type", "Entity ID", "Status", "Attempts", "Last Error"],
                    syncQueue.map((q) => [q.provider, q.entity_type, q.entity_id, q.status, q.attempts, q.last_error ?? ""]),
                  )
                }
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-start text-xs font-mono">
                <thead className="border-b border-slate-800 text-[10px] uppercase text-slate-400">
                  <tr>
                    <th className="py-2 px-2">Provider</th>
                    <th className="py-2 px-2">Entity</th>
                    <th className="py-2 px-2">Status</th>
                    <th className="py-2 px-2">Attempts</th>
                    <th className="py-2 px-2">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {syncQueue.map((q) => (
                    <tr key={q.id}>
                      <td className="py-2 px-2 uppercase text-gold-400">{q.provider}</td>
                      <td className="py-2 px-2 text-slate-200"><bdi dir="ltr">{q.entity_type} ({q.entity_id.slice(0, 8)}...)</bdi></td>
                      <td className="py-2 px-2"><StatusBadge status={q.status} /></td>
                      <td className="py-2 px-2 text-slate-300"><bdi dir="ltr">{q.attempts}</bdi></td>
                      <td className="py-2 px-2">
                        {hasPermission("integrations:write") && (
                          <button onClick={() => retrySyncMut.mutate(q.id)} className="inline-flex items-center gap-1 rounded border border-slate-700 px-2 py-1 text-[10px] text-sky-300">
                            <RotateCw className="h-2.5 w-2.5" /> {t("ai.retry")}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-2 text-xs">
            <h3 className="text-sm font-semibold text-white mb-2">{t("ai.logsTitle")} <bdi dir="ltr">({syncLogs.length})</bdi></h3>
            {syncLogs.slice(0, 8).map((l) => (
              <div key={l.id} className="rounded-lg border border-slate-800 bg-navy-950/70 p-2.5 flex justify-between gap-3">
                <span className="text-slate-200">{l.message}</span>
                <StatusBadge status={l.status} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
