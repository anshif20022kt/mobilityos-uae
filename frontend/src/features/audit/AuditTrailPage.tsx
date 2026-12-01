import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search, ShieldCheck } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { apiRequest } from "../../lib/api";
import type { AuditLogPage } from "../../types/api";

export function AuditTrailPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const [actionFilter, setActionFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [offset, setOffset] = useState(0);
  const limit = 20;

  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  if (actionFilter.trim()) params.set("action", actionFilter.trim());
  if (statusFilter) params.set("status", statusFilter);

  const { data, isLoading } = useQuery({
    queryKey: ["audit-logs", companyId, branchId, actionFilter, statusFilter, offset],
    queryFn: () =>
      apiRequest<AuditLogPage>(`/audit-logs?${params.toString()}`, {
        tenant: { accessToken, companyId, branchId },
      }),
    enabled: Boolean(accessToken && companyId && hasPermission("audit:read")),
  });

  if (!hasPermission("audit:read")) {
    return (
      <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-6 text-sm text-amber-300">
        Your active role does not hold `audit:read` permission.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">Security & Compliance Audit Trail</h1>
          <p className="text-xs text-slate-400">
            Immutable record of authentication, tenant violations, permission denials, and mutations.
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <ShieldCheck className="h-4 w-4 text-emerald-400" />
            Audit Events ({data?.total ?? 0})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-500 absolute left-3 top-2.5" />
              <input
                type="text"
                value={actionFilter}
                onChange={(e) => {
                  setOffset(0);
                  setActionFilter(e.target.value);
                }}
                placeholder="Search action (e.g. auth:, security:)"
                className="rounded-lg border border-slate-700 bg-navy-950 pl-8 pr-3 py-1.5 text-xs text-slate-200 focus:border-gold-500 focus:outline-none"
              />
            </div>
            <select
              value={statusFilter}
              onChange={(e) => {
                setOffset(0);
                setStatusFilter(e.target.value);
              }}
              className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-1.5 text-xs text-slate-200 focus:border-gold-500 focus:outline-none"
            >
              <option value="">All Statuses</option>
              <option value="success">Success</option>
              <option value="denied">Denied</option>
              <option value="failed">Failed</option>
            </select>
          </div>
        </div>

        {isLoading ? (
          <div className="text-xs text-slate-400 py-8">Loading audit events...</div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                  <tr>
                    <th className="py-2.5 px-3">Timestamp (UTC)</th>
                    <th className="py-2.5 px-3">Action</th>
                    <th className="py-2.5 px-3">Actor</th>
                    <th className="py-2.5 px-3">Resource</th>
                    <th className="py-2.5 px-3">Status</th>
                    <th className="py-2.5 px-3">Request ID</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {(data?.items ?? []).map((log) => (
                    <tr key={log.id} className="hover:bg-navy-850/60">
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-400 whitespace-nowrap">
                        {new Date(log.created_at).toISOString().replace("T", " ").slice(0, 19)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-slate-100">{log.action}</td>
                      <td className="py-2.5 px-3 text-slate-300">{log.actor_email ?? "system"}</td>
                      <td className="py-2.5 px-3 text-slate-400">
                        {log.resource_type}
                        {log.resource_id ? ` (${log.resource_id.slice(0, 8)}...)` : ""}
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                            log.status === "success"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : log.status === "denied"
                              ? "bg-amber-500/15 text-amber-400"
                              : "bg-rose-500/15 text-rose-400"
                          }`}
                        >
                          {log.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500">
                        {log.request_id ?? "—"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex items-center justify-between text-xs text-slate-400">
              <span>
                Showing {data?.items.length ?? 0} of {data?.total ?? 0} events
              </span>
              <div className="flex gap-2">
                <button
                  disabled={offset === 0}
                  onClick={() => setOffset(Math.max(0, offset - limit))}
                  className="rounded border border-slate-700 px-3 py-1 disabled:opacity-40 hover:bg-navy-800"
                >
                  Previous
                </button>
                <button
                  disabled={!data || offset + limit >= data.total}
                  onClick={() => setOffset(offset + limit)}
                  className="rounded border border-slate-700 px-3 py-1 disabled:opacity-40 hover:bg-navy-800"
                >
                  Next
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
