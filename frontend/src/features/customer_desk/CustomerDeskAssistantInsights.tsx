import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, Bot, Plus, Sparkles, Trash2 } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { useToast } from "../../components/ToastContext";
import { apiRequest, ApiError } from "../../lib/api";

interface AssistantAliasItem {
  id: string;
  alias_phrase: string;
  target_type: "model" | "category" | "intent" | "emirate";
  target_value: string;
  language: string;
  created_at: string;
}

interface AssistantInsightsPayload {
  total_messages: number;
  user_messages: number;
  unique_sessions: number;
  handoff_count: number;
  handoff_rate_pct: number;
  low_confidence_count: number;
  avg_confidence: number;
  model_version: string;
  top_intents: Array<{ intent: string; count: number }>;
  top_questions: Array<{ question: string; intent: string; language: string; count: number }>;
  low_confidence_queue: Array<{
    id: string;
    message: string;
    predicted_intent: string;
    confidence: number;
    language: string;
    created_at: string;
  }>;
  most_asked_cars: Array<{ slug: string; title: string; count: number }>;
  aliases: AssistantAliasItem[];
}

export function CustomerDeskAssistantInsights() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const { t, isRtl } = useLanguage();
  const { showToast } = useToast();
  const qc = useQueryClient();

  const canManage = hasPermission("portal:manage");
  const [aliasPhrase, setAliasPhrase] = useState("");
  const [targetType, setTargetType] = useState<"model" | "category" | "intent" | "emirate">("model");
  const [targetValue, setTargetValue] = useState("lx-600");

  const { data, isLoading } = useQuery({
    queryKey: ["customer-desk-assistant-insights", companyId, branchId],
    queryFn: () =>
      apiRequest<AssistantInsightsPayload>("/customer-desk/assistant/insights", {
        tenant: { accessToken, companyId, branchId },
      }),
    enabled: Boolean(accessToken && companyId && hasPermission("portal:read")),
  });

  const createAliasMut = useMutation({
    mutationFn: () =>
      apiRequest<AssistantAliasItem>("/customer-desk/assistant/aliases", {
        method: "POST",
        body: JSON.stringify({
          alias_phrase: aliasPhrase.trim(),
          target_type: targetType,
          target_value: targetValue.trim(),
          language: "auto",
        }),
        tenant: { accessToken, companyId, branchId },
      }),
    onSuccess: async () => {
      setAliasPhrase("");
      await qc.invalidateQueries({ queryKey: ["customer-desk-assistant-insights"] });
      showToast({ variant: "success", title: t("desk.insights.aliasSaved") });
    },
    onError: (err) => {
      showToast({
        variant: "error",
        title: "Alias save failed",
        message: err instanceof ApiError ? err.message : "Could not save synonym rule",
      });
    },
  });

  const deleteAliasMut = useMutation({
    mutationFn: (aliasId: string) =>
      apiRequest(`/customer-desk/assistant/aliases/${aliasId}`, {
        method: "DELETE",
        tenant: { accessToken, companyId, branchId },
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["customer-desk-assistant-insights"] });
      showToast({ variant: "info", title: t("desk.insights.aliasDeleted") });
    },
    onError: (err) => {
      showToast({
        variant: "error",
        title: "Delete failed",
        message: err instanceof ApiError ? err.message : "Could not delete synonym rule",
      });
    },
  });

  if (isLoading || !data) {
    return (
      <div className="space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-24 animate-pulse rounded-2xl border border-slate-800 bg-navy-900" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div dir={isRtl ? "rtl" : "ltr"} data-testid="desk-assistant-insights" className="space-y-5">
      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-4">
          <div className="text-[11px] text-slate-400">{t("desk.insights.kpiMessages")}</div>
          <div className="mt-1 text-2xl font-bold font-mono text-white">
            <bdi dir="ltr">{data.user_messages}</bdi>
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">
            <bdi dir="ltr">
              {data.unique_sessions} sessions • {data.model_version}
            </bdi>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-4">
          <div className="text-[11px] text-slate-400">{t("desk.insights.kpiHandoff")}</div>
          <div className="mt-1 text-2xl font-bold font-mono text-amber-300">
            <bdi dir="ltr">{data.handoff_rate_pct}%</bdi>
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">
            <bdi dir="ltr">{data.handoff_count} escalations</bdi>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-4">
          <div className="text-[11px] text-slate-400">{t("desk.insights.kpiLowConf")}</div>
          <div className="mt-1 text-2xl font-bold font-mono text-rose-300">
            <bdi dir="ltr">{data.low_confidence_count}</bdi>
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">{t("desk.insights.queueHint")}</div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-4">
          <div className="text-[11px] text-slate-400">{t("desk.insights.kpiAvgConf")}</div>
          <div className="mt-1 text-2xl font-bold font-mono text-emerald-300">
            <bdi dir="ltr">{Math.round(data.avg_confidence * 100)}%</bdi>
          </div>
          <div className="mt-0.5 text-[10px] text-slate-400">Scikit-learn TF-IDF + Rules</div>
        </div>
      </div>

      {/* Top Questions & Most Asked Fleet */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-6 rounded-2xl border border-slate-800 bg-navy-900/90 p-4 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Bot className="h-4 w-4 text-gold-400" />
            {t("desk.insights.topQuestions")}
          </h2>
          {data.top_questions.length === 0 ? (
            <p className="text-xs text-slate-400">{t("desk.insights.noChats")}</p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {data.top_questions.map((q, idx) => (
                <div
                  key={`${q.question}-${idx}`}
                  className="rounded-xl border border-slate-800 bg-navy-950/80 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="text-slate-100 truncate">{q.question}</div>
                    <div className="text-[10px] text-slate-400 font-mono">
                      {q.intent} • {q.language.toUpperCase()}
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-gold-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-gold-300">
                    <bdi dir="ltr">×{q.count}</bdi>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-6 rounded-2xl border border-slate-800 bg-navy-900/90 p-4 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-sky-400" />
            {t("desk.insights.mostAskedCars")}
          </h2>
          {data.most_asked_cars.length === 0 ? (
            <p className="text-xs text-slate-400">{t("desk.insights.noCarsAsked")}</p>
          ) : (
            <div className="space-y-2 max-h-64 overflow-y-auto">
              {data.most_asked_cars.map((car) => (
                <div
                  key={car.slug}
                  className="rounded-xl border border-slate-800 bg-navy-950/80 px-3 py-2 flex items-center justify-between gap-2 text-xs"
                >
                  <span className="font-semibold text-white truncate">
                    <bdi dir="ltr">{car.title}</bdi>
                  </span>
                  <span className="rounded-full bg-sky-500/15 border border-sky-500/30 px-2 py-0.5 font-mono text-[10px] font-bold text-sky-300">
                    <bdi dir="ltr">{car.count} queries</bdi>
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Low-Confidence Queue + Synonym / Alias Manager */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-2xl border border-slate-800 bg-navy-900/90 p-4 space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-400" />
            {t("desk.insights.lowConfTitle")}
          </h2>
          {data.low_confidence_queue.length === 0 ? (
            <p className="text-xs text-slate-400">{t("desk.insights.emptyQueue")}</p>
          ) : (
            <div className="space-y-2 max-h-72 overflow-y-auto">
              {data.low_confidence_queue.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-rose-500/25 bg-navy-950/80 p-3 flex items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="text-slate-200 truncate">{item.message}</div>
                    <div className="text-[10px] text-slate-400 font-mono">
                      {item.predicted_intent} ({Math.round(item.confidence * 100)}%)
                    </div>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => setAliasPhrase(item.message.slice(0, 60))}
                      className="shrink-0 rounded-lg border border-gold-500/40 bg-gold-500/10 px-2 py-1 text-[10px] font-semibold text-gold-300 hover:bg-gold-500/20"
                    >
                      {t("desk.insights.mapBtn")}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-7 rounded-2xl border border-slate-800 bg-navy-900/90 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-white">{t("desk.insights.aliasTitle")}</h2>
            <span className="text-[10px] text-slate-400 font-mono">Audited portal:manage</span>
          </div>

          {canManage && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (aliasPhrase.trim() && targetValue.trim()) {
                  createAliasMut.mutate();
                }
              }}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2"
            >
              <input
                type="text"
                required
                value={aliasPhrase}
                onChange={(e) => setAliasPhrase(e.target.value)}
                placeholder={t("desk.insights.aliasPlaceholder")}
                className="sm:col-span-5 rounded-xl border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white"
              />
              <select
                value={targetType}
                onChange={(e) => setTargetType(e.target.value as "model" | "category" | "intent" | "emirate")}
                aria-label="Target type"
                className="sm:col-span-3 rounded-xl border border-slate-700 bg-navy-950 px-2.5 py-2 text-xs text-white"
              >
                <option value="model">Model Slug</option>
                <option value="category">Category</option>
                <option value="emirate">Emirate</option>
                <option value="intent">Intent</option>
              </select>
              <input
                type="text"
                required
                dir="ltr"
                value={targetValue}
                onChange={(e) => setTargetValue(e.target.value)}
                placeholder="lx-600"
                className="sm:col-span-2 rounded-xl border border-slate-700 bg-navy-950 px-2.5 py-2 text-xs text-white font-mono"
              />
              <button
                type="submit"
                disabled={createAliasMut.isPending}
                data-testid="desk-alias-add-btn"
                className="sm:col-span-2 inline-flex items-center justify-center gap-1 rounded-xl bg-gold-500 px-3 py-2 text-xs font-bold text-navy-950 hover:bg-gold-400 disabled:opacity-60"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>{t("desk.insights.addBtn")}</span>
              </button>
            </form>
          )}

          <div className="max-h-60 overflow-y-auto rounded-xl border border-slate-800 bg-navy-950/80 divide-y divide-slate-800/70">
            {data.aliases.length === 0 ? (
              <div className="p-3 text-xs text-slate-400">{t("desk.insights.noAliases")}</div>
            ) : (
              data.aliases.map((al) => (
                <div key={al.id} className="px-3 py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="min-w-0 flex items-center gap-2 flex-wrap">
                    <span className="font-semibold text-white">&ldquo;{al.alias_phrase}&rdquo;</span>
                    <span className="text-slate-500">→</span>
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-sky-300">
                      {al.target_type}:{al.target_value}
                    </span>
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => deleteAliasMut.mutate(al.id)}
                      aria-label={`Delete alias ${al.alias_phrase}`}
                      className="rounded-lg p-1 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
