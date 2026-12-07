import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Shield, UserPlus, Users, X } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { AccessRestrictedCard } from "../../components/AccessRestrictedCard";
import { ExportCsvButton } from "../../components/DataTableUtils";
import { ApiError, apiRequest } from "../../lib/api";
import { downloadCsv } from "../../lib/validation";
import type { Branch, Role, UserRecord } from "../../types/api";

export function IdentityPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const queryClient = useQueryClient();
  const [showUserModal, setShowUserModal] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [userForm, setUserForm] = useState({
    email: "",
    full_name: "",
    job_title: "",
    employee_code: "",
    password: "",
    role_code: "operations_supervisor",
    scope_all_branches: false,
    branch_ids: [] as string[],
  });

  const tenant = { accessToken, companyId, branchId };

  const { data: users = [], isLoading: loadingUsers } = useQuery({
    queryKey: ["users", companyId, branchId],
    queryFn: () => apiRequest<UserRecord[]>("/users", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("users:read")),
  });

  const { data: roles = [] } = useQuery({
    queryKey: ["roles", companyId],
    queryFn: () => apiRequest<Role[]>("/roles", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("roles:read")),
  });

  const { data: branches = [] } = useQuery({
    queryKey: ["branches", companyId],
    queryFn: () => apiRequest<Branch[]>("/branches", { tenant: { accessToken, companyId } }),
    enabled: Boolean(accessToken && companyId && hasPermission("branches:read")),
  });

  const createUserMutation = useMutation({
    mutationFn: () =>
      apiRequest<UserRecord>("/users", {
        method: "POST",
        tenant,
        body: JSON.stringify({
          ...userForm,
          employee_code: userForm.employee_code || null,
        }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["users"] });
      await queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setShowUserModal(false);
      setUserForm({
        email: "",
        full_name: "",
        job_title: "",
        employee_code: "",
        password: "",
        role_code: "operations_supervisor",
        scope_all_branches: false,
        branch_ids: [],
      });
      setFormError(null);
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.message : "Failed to provision user.");
    },
  });

  const toggleBranchSelection = (id: string) => {
    setUserForm((prev) => ({
      ...prev,
      branch_ids: prev.branch_ids.includes(id)
        ? prev.branch_ids.filter((b) => b !== id)
        : [...prev.branch_ids, id],
    }));
  };

  if (!hasPermission("users:read")) {
    return <AccessRestrictedCard permission="users:read" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">HR Workforce, Identity & RBAC Matrix</h1>
          <p className="text-xs text-slate-400">
            Company-isolated employee directory, branch-level access scopes, and approval hierarchies.
          </p>
        </div>
        {hasPermission("users:write") && (
          <button
            onClick={() => {
              setFormError(null);
              setShowUserModal(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-3.5 py-2 text-xs font-semibold text-navy-950 transition-colors"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Provision Employee
          </button>
        )}
      </div>

      {/* Workforce Table */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Users className="h-4 w-4 text-gold-400" />
            Company Workforce ({users.length})
          </div>
          <ExportCsvButton
            disabled={users.length === 0}
            onClick={() =>
              downloadCsv(
                "mobilityos-workforce-users.csv",
                ["Employee Code", "Full Name", "Email", "Job Title", "Role", "Branch Scope", "Status"],
                users.map((u) => [
                  u.employee_code ?? "",
                  u.full_name,
                  u.email,
                  u.job_title,
                  u.company_role_code,
                  u.scope_all_branches ? "All Branches" : `${u.assigned_branch_ids.length} Assigned`,
                  u.is_active ? "Active" : "Inactive",
                ]),
              )
            }
          />
        </div>

        {!hasPermission("users:read") ? (
          <div className="text-xs text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-lg p-4">
            Your active role does not hold `users:read` permission to view employee records.
          </div>
        ) : loadingUsers ? (
          <div className="text-xs text-slate-400 py-6">Loading company workforce...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="py-2.5 px-3">Emp ID</th>
                  <th className="py-2.5 px-3">Employee</th>
                  <th className="py-2.5 px-3">Title</th>
                  <th className="py-2.5 px-3">RBAC Role</th>
                  <th className="py-2.5 px-3">Branch Scope</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-navy-850/60">
                    <td className="py-3 px-3 font-mono text-slate-400">{u.employee_code ?? "—"}</td>
                    <td className="py-3 px-3">
                      <div className="font-medium text-slate-100">{u.full_name}</div>
                      <div className="text-[11px] text-slate-400">{u.email}</div>
                    </td>
                    <td className="py-3 px-3 text-slate-300">{u.job_title}</td>
                    <td className="py-3 px-3">
                      <span className="rounded bg-gold-500/15 px-2 py-0.5 text-[11px] text-gold-400 font-medium">
                        {u.company_role_name}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-slate-300">
                      {u.scope_all_branches ? (
                        <span className="text-sky-400 font-medium">All Company Branches</span>
                      ) : (
                        <span className="font-mono text-[11px]">
                          {u.assigned_branch_ids.length} Branch(es)
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-medium ${
                          u.is_active
                            ? "bg-emerald-500/15 text-emerald-400"
                            : "bg-rose-500/15 text-rose-400"
                        }`}
                      >
                        {u.is_active ? "Active" : "Disabled"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* RBAC Hierarchy Matrix */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-white mb-4">
          <Shield className="h-4 w-4 text-sky-400" />
          Approval Hierarchy & RBAC Roles ({roles.length})
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {roles.map((role) => (
            <div key={role.id} className="rounded-lg border border-slate-800 bg-navy-950/60 p-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-white">{role.name}</span>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] font-mono text-gold-400">
                  Level {role.hierarchy_level}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">{role.description}</p>
              <div className="mt-2.5 flex flex-wrap gap-1">
                {role.permissions.map((p) => (
                  <span
                    key={p.id}
                    className="rounded border border-slate-800 bg-navy-900 px-1.5 py-0.5 text-[10px] font-mono text-slate-300"
                  >
                    {p.code}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Provision Employee Modal */}
      {showUserModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-lg rounded-2xl border border-slate-700 bg-navy-900 p-6 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">Provision Employee in Active Company</h3>
              <button onClick={() => setShowUserModal(false)} className="text-slate-400 hover:text-white">
                <X className="h-4 w-4" />
              </button>
            </div>
            {formError && (
              <div className="mb-3 rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                {formError}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                createUserMutation.mutate();
              }}
              className="space-y-3 text-xs"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Full Name</label>
                  <input
                    required
                    value={userForm.full_name}
                    onChange={(e) => setUserForm({ ...userForm, full_name: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Employee Code</label>
                  <input
                    placeholder="EMP-0101"
                    value={userForm.employee_code}
                    onChange={(e) => setUserForm({ ...userForm, employee_code: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Corporate Email</label>
                  <input
                    type="email"
                    required
                    value={userForm.email}
                    onChange={(e) => setUserForm({ ...userForm, email: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Job Title</label>
                  <input
                    required
                    value={userForm.job_title}
                    onChange={(e) => setUserForm({ ...userForm, job_title: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Initial Password</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={userForm.password}
                    onChange={(e) => setUserForm({ ...userForm, password: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">RBAC Role</label>
                  <select
                    value={userForm.role_code}
                    onChange={(e) => setUserForm({ ...userForm, role_code: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  >
                    {roles.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.name} (L{r.hierarchy_level})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2 pt-1 text-slate-300">
                <input
                  type="checkbox"
                  checked={userForm.scope_all_branches}
                  onChange={(e) =>
                    setUserForm({ ...userForm, scope_all_branches: e.target.checked })
                  }
                />
                Grant access to all branches in this company
              </label>

              {!userForm.scope_all_branches && (
                <div>
                  <div className="text-slate-400 mb-1.5">Assign Emirate Branches</div>
                  <div className="grid grid-cols-2 gap-2">
                    {branches.map((b) => (
                      <label
                        key={b.id}
                        className="flex items-center gap-2 rounded border border-slate-800 bg-navy-950 px-2.5 py-2 cursor-pointer"
                      >
                        <input
                          type="checkbox"
                          checked={userForm.branch_ids.includes(b.id)}
                          onChange={() => toggleBranchSelection(b.id)}
                        />
                        <span className="truncate">
                          {b.code} ({b.emirate})
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={createUserMutation.isPending}
                className="w-full rounded-lg bg-gold-500 hover:bg-gold-400 py-2.5 text-xs font-semibold text-navy-950"
              >
                {createUserMutation.isPending ? "Provisioning..." : "Create User"}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
