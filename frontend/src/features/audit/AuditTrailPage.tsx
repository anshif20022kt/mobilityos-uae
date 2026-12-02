import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Eye, KeyRound, Search, Settings, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { ExportCsvButton, RefreshStatusBar, usePageAutoRefresh } from "../../components/DataTableUtils";
import { StatusBadge } from "../../components/StatusBadge";
import { apiRequest } from "../../lib/api";
import { downloadCsv } from "../../lib/validation";
import type { AuditLogPage, AuditLogRecord } from "../../types/api";

export function AuditTrailPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const qc = useQueryClient();
  const tenant = { accessToken, companyId, branchId };
  const [tab, setTab] = useState<"audit" | "security" | "admin">("audit");
  const [actionFilter, setActionFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [userFilter, setUserFilter] = useState("");
  const [moduleFilter, setModuleFilter] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [selectedLog, setSelectedLog] = useState<AuditLogRecord | null>(null);
  const [offset, setOffset] = useState(0);
  const [mfaSecret, setMfaSecret] = useState<{ secret: string; recovery_codes: string[] } | null>(null);
  const [totpCode, setTotpCode] = useState("");
  const [mfaMsg, setMfaMsg] = useState<string | null>(null);
  const limit = 20;

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && selectedLog) {
        setSelectedLog(null);
      }
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [selectedLog]);

  const params = new URLSearchParams({ limit: String(limit), offset: String(offset) });
  if (actionFilter.trim()) params.set("action", actionFilter.trim());
  if (statusFilter) params.set("status", statusFilter);
  if (userFilter.trim()) params.set("actor_email", userFilter.trim());
  if (moduleFilter !== "all") params.set("module", moduleFilter);
  if (dateFrom) params.set("date_from", dateFrom);
  if (dateTo) params.set("date_to", dateTo);

  const { data, isLoading, refetch } = useQuery({
    queryKey: ["audit-logs", companyId, branchId, actionFilter, statusFilter, userFilter, moduleFilter, dateFrom, dateTo, offset],
    queryFn: () => apiRequest<AuditLogPage>(`/audit-logs?${params.toString()}`, { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("audit:read") && tab === "audit"),
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetch(), 45000);

  const { data: mfaStatus } = useQuery({
    queryKey: ["sec-mfa-status"],
    queryFn: () => apiRequest<{ mfa_enabled: boolean; mfa_method: string; last_verified_at: string | null }>("/security/mfa/status", { tenant }),
    enabled: Boolean(accessToken && tab === "security"),
  });

  const { data: sessions = [] } = useQuery({
    queryKey: ["sec-sessions"],
    queryFn: () => apiRequest<Array<{ id: string; token_jti: string; created_at: string; is_active: boolean }>>("/security/sessions", { tenant }),
    enabled: Boolean(accessToken && tab === "security"),
  });

  const { data: posture } = useQuery({
    queryKey: ["sec-posture", companyId],
    queryFn: () => apiRequest<{ failed_logins_24h: number; denied_access_24h: number; mfa_enrolled_users_group: number; rate_limiting_active: boolean }>("/security/posture", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("audit:read") && tab === "security"),
  });

  const { data: tenantCfg } = useQuery({
    queryKey: ["admin-tenant-config", companyId],
    queryFn: () => apiRequest<{ release_version: string; environment_mode: string; rate_limit_rpm: number; pdpl_retention_days: number; feature_flags: Record<string, boolean> }>("/admin/tenant-config", { tenant }),
    enabled: Boolean(accessToken && companyId && tab === "admin"),
  });

  const { data: policies = [] } = useQuery({
    queryKey: ["admin-policies", companyId],
    queryFn: () => apiRequest<Array<{ id: string; policy_code: string; domain: string; min_amount_aed: number; required_role_hierarchy: number; is_active: boolean }>>("/admin/approval-policies", { tenant }),
    enabled: Boolean(accessToken && companyId && tab === "admin"),
  });

  const { data: jobs = [] } = useQuery({
    queryKey: ["admin-jobs", companyId],
    queryFn: () => apiRequest<Array<{ id: string; job_name: string; job_type: string; status: string; records_processed: number; started_at: string }>>("/admin/jobs", { tenant }),
    enabled: Boolean(accessToken && companyId && tab === "admin"),
  });

  const enrollMfaMut = useMutation({
    mutationFn: () => apiRequest<{ secret: string; recovery_codes: string[] }>("/security/mfa/enroll", { method: "POST", tenant }),
    onSuccess: (res) => { setMfaSecret(res); setMfaMsg("Enter code from authenticator app to activate MFA."); },
  });

  const verifyMfaMut = useMutation({
    mutationFn: () => apiRequest("/security/mfa/verify", { method: "POST", tenant, body: JSON.stringify({ code: totpCode }) }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["sec-mfa-status"] });
      setMfaMsg("MFA activated successfully.");
      setTotpCode("");
    },
    onError: () => setMfaMsg("Invalid TOTP code."),
  });

  const revokeSessMut = useMutation({
    mutationFn: (id: string) => apiRequest(`/security/sessions/${id}/revoke`, { method: "POST", tenant }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["sec-sessions"] }); },
  });

  const toggleFlagMut = useMutation({
    mutationFn: ({ key, val }: { key: string; val: boolean }) =>
      apiRequest("/admin/tenant-config", {
        method: "PATCH",
        tenant,
        body: JSON.stringify({ feature_flags: { [key]: val } }),
      }),
    onSuccess: async () => { await qc.invalidateQueries({ queryKey: ["admin-tenant-config"] }); },
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white">Security, Audit & Enterprise Administration</h1>
          <p className="text-xs text-slate-400">
            Immutable compliance trail, MFA/TOTP & session governance, tenant feature flags & approval hierarchies.
          </p>
        </div>
        <RefreshStatusBar
          lastUpdated={lastUpdated}
          isRefreshing={isRefreshing}
          onRefresh={() => void triggerRefresh()}
        />
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
        {[
          { id: "audit", label: "Audit Trail", icon: ShieldCheck },
          { id: "security", label: "MFA & Sessions", icon: KeyRound },
          { id: "admin", label: "Tenant Config & Policies", icon: Settings },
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

      {tab === "audit" && (
        <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="text-sm font-semibold text-white">Audit Events ({data?.total ?? 0})</div>
            <ExportCsvButton
              disabled={(data?.items ?? []).length === 0}
              onClick={() =>
                downloadCsv(
                  "mobilityos-audit-logs.csv",
                  ["Timestamp", "Action", "Module", "Actor", "Status", "Resource ID", "Request ID", "IP Address"],
                  (data?.items ?? []).map((log) => [
                    log.created_at,
                    log.action,
                    log.resource_type,
                    log.actor_email ?? "system",
                    log.status,
                    log.resource_id ?? "",
                    log.request_id ?? "",
                    log.ip_address ?? "",
                  ]),
                )
              }
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-2.5" />
              <input
                aria-label="Filter by action"
                value={actionFilter}
                onChange={(e) => { setOffset(0); setActionFilter(e.target.value); }}
                placeholder="Filter action..."
                className="w-full rounded-lg border border-slate-700 bg-navy-950 pl-8 pr-3 py-1.5 text-xs text-slate-200"
              />
            </div>
            <input
              aria-label="Filter by user email"
              value={userFilter}
              onChange={(e) => { setOffset(0); setUserFilter(e.target.value); }}
              placeholder="Filter user email..."
              className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-1.5 text-xs text-slate-200"
            />
            <select
              aria-label="Filter by status"
              value={statusFilter}
              onChange={(e) => { setOffset(0); setStatusFilter(e.target.value); }}
              className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-1.5 text-xs text-slate-200"
            >
              <option value="">All Statuses</option>
              <option value="success">Success</option>
              <option value="denied">Denied</option>
              <option value="failed">Failed</option>
            </select>
            <select
              aria-label="Filter by module"
              value={moduleFilter}
              onChange={(e) => { setOffset(0); setModuleFilter(e.target.value); }}
              className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-1.5 text-xs text-slate-200"
            >
              <option value="all">All Modules</option>
              <option value="auth">Auth & Session</option>
              <option value="documents">Document OCR</option>
              <option value="crm">CRM & Sales</option>
              <option value="fleet">Fleet & Assets</option>
              <option value="rentals">Rentals</option>
              <option value="finance">Finance & VAT</option>
              <option value="workshop">Workshop</option>
              <option value="procurement">Procurement</option>
              <option value="hr">HR & WPS</option>
              <option value="automation">Automation</option>
              <option value="ai">AI Agents</option>
              <option value="users">Users & RBAC</option>
            </select>
            <input
              type="date"
              aria-label="Date from"
              value={dateFrom}
              onChange={(e) => { setOffset(0); setDateFrom(e.target.value); }}
              className="rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-1.5 text-xs text-slate-200"
            />
            <div className="flex gap-1.5">
              <input
                type="date"
                aria-label="Date to"
                value={dateTo}
                onChange={(e) => { setOffset(0); setDateTo(e.target.value); }}
                className="flex-1 min-w-0 rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-1.5 text-xs text-slate-200"
              />
              {(actionFilter || statusFilter || userFilter || moduleFilter !== "all" || dateFrom || dateTo) && (
                <button
                  type="button"
                  onClick={() => {
                    setOffset(0);
                    setActionFilter("");
                    setStatusFilter("");
                    setUserFilter("");
                    setModuleFilter("all");
                    setDateFrom("");
                    setDateTo("");
                  }}
                  className="rounded-lg border border-slate-700 px-2.5 py-1.5 text-[11px] text-slate-300 hover:bg-navy-800"
                >
                  Clear
                </button>
              )}
            </div>
          </div>

          {isLoading ? (
            <div className="text-xs text-slate-400 py-6">Loading audit events...</div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                    <tr>
                      <th className="py-2 px-3">Timestamp</th>
                      <th className="py-2 px-3">Action</th>
                      <th className="py-2 px-3">Module</th>
                      <th className="py-2 px-3">Actor</th>
                      <th className="py-2 px-3">Status</th>
                      <th className="py-2 px-3 text-right">Inspect</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {(data?.items ?? []).map((log) => (
                      <tr
                        key={log.id}
                        onClick={() => setSelectedLog(log)}
                        className="cursor-pointer hover:bg-navy-950/70 transition-colors"
                      >
                        <td className="py-2 px-3 font-mono text-[11px] text-slate-400">{new Date(log.created_at).toISOString().replace("T", " ").slice(0, 19)}</td>
                        <td className="py-2 px-3 font-mono text-slate-100">{log.action}</td>
                        <td className="py-2 px-3 font-mono text-[11px] text-sky-300">{log.resource_type}</td>
                        <td className="py-2 px-3 text-slate-300">{log.actor_email ?? "system"}</td>
                        <td className="py-2 px-3">
                          <StatusBadge status={log.status} />
                        </td>
                        <td className="py-2 px-3 text-right">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedLog(log);
                            }}
                            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-navy-950 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                          >
                            <Eye className="h-3 w-3" /> Details
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="mt-4 flex justify-end gap-2 text-xs">
                <button disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))} className="rounded border border-slate-700 px-3 py-1 disabled:opacity-40">Prev</button>
                <button disabled={!data || offset + limit >= data.total} onClick={() => setOffset(offset + limit)} className="rounded border border-slate-700 px-3 py-1 disabled:opacity-40">Next</button>
              </div>
            </>
          )}
        </div>
      )}

      {tab === "security" && (
        <div className="space-y-6">
          {posture && (
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
              <div className="rounded-xl border border-slate-800 bg-navy-900 p-4"><div className="text-slate-400">Failed Logins (24h)</div><div className="mt-1 text-lg font-mono font-bold text-white">{posture.failed_logins_24h}</div></div>
              <div className="rounded-xl border border-slate-800 bg-navy-900 p-4"><div className="text-slate-400">Denied Access (24h)</div><div className="mt-1 text-lg font-mono font-bold text-amber-400">{posture.denied_access_24h}</div></div>
              <div className="rounded-xl border border-slate-800 bg-navy-900 p-4"><div className="text-slate-400">MFA Enrolled Users</div><div className="mt-1 text-lg font-mono font-bold text-emerald-400">{posture.mfa_enrolled_users_group}</div></div>
              <div className="rounded-xl border border-slate-800 bg-navy-900 p-4"><div className="text-slate-400">API Rate Limiter</div><div className="mt-1 text-lg font-mono font-bold text-sky-400">{posture.rate_limiting_active ? "ACTIVE" : "OFF"}</div></div>
            </div>
          )}

          <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <div className="font-semibold text-white flex items-center gap-2">
                <ShieldAlert className="h-4 w-4 text-gold-400" />
                MFA Status: <span className="font-mono text-sky-300">{mfaStatus?.mfa_enabled ? "ENABLED (TOTP)" : "READY TO ENROLL"}</span>
              </div>
              <button onClick={() => enrollMfaMut.mutate()} className="rounded-lg bg-gold-500 px-3 py-1.5 font-semibold text-navy-950">
                Generate TOTP Secret
              </button>
            </div>
            {mfaSecret && (
              <div className="rounded-lg border border-slate-800 bg-navy-950 p-3 space-y-2 font-mono text-[11px]">
                <div className="text-gold-400">Secret (Base32): {mfaSecret.secret}</div>
                <div className="text-slate-400">Recovery Codes: {mfaSecret.recovery_codes.join(", ")}</div>
                <div className="flex gap-2 pt-1">
                  <input placeholder="6-digit TOTP code" value={totpCode} onChange={(e) => setTotpCode(e.target.value)} className="rounded border border-slate-700 bg-navy-900 px-2.5 py-1 text-white" />
                  <button onClick={() => verifyMfaMut.mutate()} className="rounded bg-emerald-500/20 px-3 py-1 text-emerald-300">Verify & Enable</button>
                </div>
              </div>
            )}
            {mfaMsg && <div className="text-emerald-300 font-mono">{mfaMsg}</div>}
          </div>

          <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 text-xs">
            <h3 className="text-sm font-semibold text-white mb-3">Active User Sessions ({sessions.length})</h3>
            <div className="space-y-2">
              {sessions.map((s) => (
                <div key={s.id} className="flex items-center justify-between rounded border border-slate-800 bg-navy-950 p-2.5 font-mono">
                  <span className="text-slate-300">JTI {s.token_jti.slice(0, 12)}... • {s.is_active ? "ACTIVE" : "REVOKED"}</span>
                  {s.is_active && (
                    <button onClick={() => revokeSessMut.mutate(s.id)} className="rounded bg-rose-500/20 px-2 py-1 text-[10px] text-rose-300">Revoke</button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {tab === "admin" && tenantCfg && (
        <div className="space-y-6 text-xs">
          <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-4">
            <div className="flex justify-between items-center">
              <h3 className="text-sm font-semibold text-white">Release {tenantCfg.release_version} Feature Flags & PDPL Settings</h3>
              <span className="font-mono text-gold-400">Mode: {tenantCfg.environment_mode.toUpperCase()} • {tenantCfg.rate_limit_rpm} RPM • PDPL {tenantCfg.pdpl_retention_days}d</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {Object.entries(tenantCfg.feature_flags).map(([key, enabled]) => (
                <label key={key} className="flex items-center justify-between rounded-lg border border-slate-800 bg-navy-950 p-3 cursor-pointer">
                  <span className="font-mono text-slate-200">{key}</span>
                  <input
                    type="checkbox"
                    checked={enabled}
                    disabled={!hasPermission("companies:write")}
                    onChange={(e) => toggleFlagMut.mutate({ key, val: e.target.checked })}
                  />
                </label>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
              <h3 className="text-sm font-semibold text-white mb-3">Configurable Approval Policies ({policies.length})</h3>
              <div className="space-y-2 font-mono">
                {policies.map((p) => (
                  <div key={p.id} className="flex justify-between rounded bg-navy-950 p-2.5 border border-slate-800">
                    <span className="text-gold-400">{p.policy_code} ({p.domain})</span>
                    <span className="text-slate-300">Min AED {p.min_amount_aed.toLocaleString()} • L{p.required_role_hierarchy}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
              <h3 className="text-sm font-semibold text-white mb-3">Background Job Monitor ({jobs.length})</h3>
              <div className="space-y-2 font-mono">
                {jobs.map((j) => (
                  <div key={j.id} className="flex justify-between rounded bg-navy-950 p-2.5 border border-slate-800">
                    <span className="text-slate-200">{j.job_name}</span>
                    <span className="text-emerald-400">{j.status} ({j.records_processed} recs)</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
      {selectedLog && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Audit event detail for ${selectedLog.action}`}
          className="fixed inset-0 z-50 flex justify-end bg-black/65 backdrop-blur-xs"
          onClick={() => setSelectedLog(null)}
        >
          <aside
            className="h-full w-full max-w-lg overflow-y-auto border-l border-slate-700 bg-navy-900 p-6 shadow-2xl space-y-5 text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-gold-400 font-semibold">{selectedLog.action}</span>
                  <StatusBadge status={selectedLog.status} />
                </div>
                <p className="text-[11px] text-slate-400 mt-1 font-mono">
                  {new Date(selectedLog.created_at).toISOString()}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close audit detail panel"
                onClick={() => setSelectedLog(null)}
                className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                { label: "Actor Email", value: selectedLog.actor_email ?? "system" },
                { label: "Actor User ID", value: selectedLog.actor_user_id ?? "—" },
                { label: "Module / Resource", value: selectedLog.resource_type },
                { label: "Resource ID", value: selectedLog.resource_id ?? "—" },
                { label: "Request ID", value: selectedLog.request_id ?? "—" },
                { label: "IP Address", value: selectedLog.ip_address ?? "—" },
                { label: "Company ID", value: selectedLog.company_id ?? "—" },
                { label: "Branch ID", value: selectedLog.branch_id ?? "Company-Wide" },
              ].map((field) => (
                <div key={field.label} className="rounded-lg border border-slate-800 bg-navy-950 p-2.5">
                  <p className="text-[10px] font-mono uppercase text-slate-500">{field.label}</p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-200 break-all">{field.value}</p>
                </div>
              ))}
            </div>

            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">Before State</h3>
              <pre className="rounded-xl border border-slate-800 bg-navy-950 p-3 font-mono text-[11px] text-slate-300 overflow-x-auto">
                {selectedLog.before_state ? JSON.stringify(selectedLog.before_state, null, 2) : "null"}
              </pre>
            </div>

            <div>
              <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">After State / Event Payload</h3>
              <pre className="rounded-xl border border-slate-800 bg-navy-950 p-3 font-mono text-[11px] text-emerald-300 overflow-x-auto">
                {selectedLog.after_state ? JSON.stringify(selectedLog.after_state, null, 2) : "null"}
              </pre>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
