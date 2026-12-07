import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, MapPin, Plus, Search, X } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { AccessRestrictedCard } from "../../components/AccessRestrictedCard";
import { ExportCsvButton } from "../../components/DataTableUtils";
import { ApiError, apiRequest } from "../../lib/api";
import { downloadCsv } from "../../lib/validation";
import type { Branch, Company, Department } from "../../types/api";

const UAE_EMIRATES = ["Dubai", "Abu Dhabi", "Sharjah", "Ajman", "Al Ain"];

export function OrganizationPage() {
  const { accessToken, companyId, branchId, hasPermission, refreshUser } = useAuth();
  const { t, isRtl } = useLanguage();
  const queryClient = useQueryClient();
  const [searchTerm, setSearchTerm] = useState("");
  const [showBranchModal, setShowBranchModal] = useState(false);
  const [showDeptModal, setShowDeptModal] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [branchForm, setBranchForm] = useState({
    code: "",
    name: "",
    emirate: "Dubai",
    address: "",
    phone: "",
    manager_name: "",
    is_headquarters: false,
  });

  const [deptForm, setDeptForm] = useState({
    code: "",
    name: "",
    cost_center_code: "",
    branch_id: "",
  });

  const tenant = { accessToken, companyId, branchId };

  const { data: companies = [] } = useQuery({
    queryKey: ["companies", companyId],
    queryFn: () => apiRequest<Company[]>("/companies", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("companies:read")),
  });

  const { data: branches = [] } = useQuery({
    queryKey: ["branches", companyId, branchId],
    queryFn: () => apiRequest<Branch[]>("/branches", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("branches:read")),
  });

  const { data: departments = [] } = useQuery({
    queryKey: ["departments", companyId, branchId],
    queryFn: () => apiRequest<Department[]>("/departments", { tenant }),
    enabled: Boolean(accessToken && companyId && hasPermission("departments:read")),
  });

  const createBranchMutation = useMutation({
    mutationFn: () =>
      apiRequest<Branch>("/branches", {
        method: "POST",
        tenant,
        body: JSON.stringify(branchForm),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["branches"] });
      await queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      await refreshUser();
      setShowBranchModal(false);
      setBranchForm({
        code: "",
        name: "",
        emirate: "Dubai",
        address: "",
        phone: "",
        manager_name: "",
        is_headquarters: false,
      });
      setFormError(null);
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.message : "Failed to create branch.");
    },
  });

  const createDeptMutation = useMutation({
    mutationFn: () =>
      apiRequest<Department>("/departments", {
        method: "POST",
        tenant,
        body: JSON.stringify({
          code: deptForm.code,
          name: deptForm.name,
          cost_center_code: deptForm.cost_center_code || null,
          branch_id: deptForm.branch_id || null,
        }),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["departments"] });
      await queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
      setShowDeptModal(false);
      setDeptForm({ code: "", name: "", cost_center_code: "", branch_id: "" });
      setFormError(null);
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.message : "Failed to create department.");
    },
  });

  const filteredBranches = branches.filter(
    (b) =>
      b.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      b.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
      b.emirate.toLowerCase().includes(searchTerm.toLowerCase())
  );

  if (!hasPermission("branches:read") && !hasPermission("companies:read")) {
    return <AccessRestrictedCard permission="branches:read" />;
  }

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-white">{t("org.title")}</h1>
          <p className="text-xs text-slate-400">
            {t("org.subtitle")}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {hasPermission("branches:write") && (
            <button
              onClick={() => {
                setFormError(null);
                setShowBranchModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-3.5 py-2 text-xs font-semibold text-navy-950 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              {t("org.newBranch")}
            </button>
          )}
          {hasPermission("departments:write") && (
            <button
              onClick={() => {
                setFormError(null);
                setShowDeptModal(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-navy-900 hover:bg-navy-800 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors"
            >
              <Plus className="h-3.5 w-3.5" />
              {t("org.newDept")}
            </button>
          )}
        </div>
      </div>

      {/* Operating Companies */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex items-center gap-2 text-sm font-semibold text-white mb-4">
          <Building2 className="h-4 w-4 text-gold-400" />
          {t("org.entitiesTitle")} <bdi dir="ltr">({companies.length})</bdi>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {companies.map((c) => (
            <div
              key={c.id}
              className={`rounded-xl border p-4 ${
                c.id === companyId
                  ? "border-gold-500/50 bg-gold-500/5"
                  : "border-slate-800 bg-navy-950/60"
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs font-bold text-gold-400"><bdi dir="ltr">{c.code}</bdi></span>
                <span className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300">
                  {c.emirate}
                </span>
              </div>
              <div className="mt-2 text-sm font-semibold text-white">{c.name}</div>
              {c.legal_name_ar && (
                <div className="mt-0.5 text-xs text-slate-400" dir="rtl">
                  {c.legal_name_ar}
                </div>
              )}
              <div className="mt-3 pt-3 border-t border-slate-800/80 space-y-1 text-[11px] text-slate-400 font-mono">
                <div><bdi dir="ltr">{c.trade_license_no}</bdi></div>
                <div><bdi dir="ltr">TRN {c.trn}</bdi></div>
                <div>
                  <bdi dir="ltr">{c.currency} • {c.vat_rate}% {t("shell.vatLabel")}</bdi>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Emirate Branches Table */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <MapPin className="h-4 w-4 text-sky-400" />
            {t("org.branchesTitle")} <bdi dir="ltr">({filteredBranches.length})</bdi>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-full sm:w-64">
              <Search className="h-3.5 w-3.5 text-slate-500 absolute start-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder={t("org.searchPlaceholder")}
                className="w-full rounded-lg border border-slate-700 bg-navy-950 ps-8 pe-3 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:border-gold-500 focus:outline-none"
              />
            </div>
            <ExportCsvButton
              disabled={filteredBranches.length === 0}
              onClick={() =>
                downloadCsv(
                  "mobilityos-branches.csv",
                  ["Code", "Branch Name", "Emirate", "Manager", "Address", "HQ"],
                  filteredBranches.map((b) => [
                    b.code,
                    b.name,
                    b.emirate,
                    b.manager_name ?? "",
                    b.address ?? "",
                    b.is_headquarters ? "HQ" : "Branch",
                  ]),
                )
              }
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-start text-xs">
            <thead className="border-b border-slate-800 text-[11px] uppercase tracking-wider text-slate-400">
              <tr>
                <th className="py-2.5 px-3">{t("org.col.code")}</th>
                <th className="py-2.5 px-3">{t("org.col.name")}</th>
                <th className="py-2.5 px-3">{t("org.col.emirate")}</th>
                <th className="py-2.5 px-3">{t("org.col.manager")}</th>
                <th className="py-2.5 px-3">{t("org.col.address")}</th>
                <th className="py-2.5 px-3">{t("org.col.type")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {filteredBranches.map((b) => (
                <tr key={b.id} className="hover:bg-navy-850/60">
                  <td className="py-3 px-3 font-mono font-semibold text-gold-400"><bdi dir="ltr">{b.code}</bdi></td>
                  <td className="py-3 px-3 text-slate-100 font-medium">{b.name}</td>
                  <td className="py-3 px-3">
                    <span className="rounded bg-sky-500/15 px-2 py-0.5 text-[11px] text-sky-300">
                      {b.emirate}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-slate-300">{b.manager_name ?? "—"}</td>
                  <td className="py-3 px-3 text-slate-400 max-w-xs truncate">{b.address}</td>
                  <td className="py-3 px-3">
                    {b.is_headquarters ? (
                      <span className="rounded bg-gold-500/15 px-2 py-0.5 text-[10px] font-semibold text-gold-400">
                        {t("org.hq")}
                      </span>
                    ) : (
                      <span className="text-slate-500">{t("org.regional")}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Departments Table */}
      <div className="rounded-xl border border-slate-800 bg-navy-900/90 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <h2 className="text-sm font-semibold text-white">
            {t("org.deptsTitle")} <bdi dir="ltr">({departments.length})</bdi>
          </h2>
          <ExportCsvButton
            disabled={departments.length === 0}
            onClick={() =>
              downloadCsv(
                "mobilityos-departments.csv",
                ["Code", "Department Name", "Cost Center"],
                departments.map((d) => [d.code, d.name, d.cost_center_code ?? ""]),
              )
            }
          />
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {departments.map((d) => (
            <div key={d.id} className="rounded-lg border border-slate-800 bg-navy-950/60 p-3.5">
              <div className="flex items-center justify-between">
                <span className="font-mono text-xs text-sky-400 font-semibold"><bdi dir="ltr">{d.code}</bdi></span>
                {d.cost_center_code && (
                  <span className="text-[10px] font-mono text-slate-400"><bdi dir="ltr">{d.cost_center_code}</bdi></span>
                )}
              </div>
              <div className="mt-1.5 text-xs font-medium text-slate-100">{d.name}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Create Branch Modal */}
      {showBranchModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-navy-900 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">{t("org.modal.branchTitle")}</h3>
              <button onClick={() => setShowBranchModal(false)} className="text-slate-400 hover:text-white">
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
                createBranchMutation.mutate();
              }}
              className="space-y-3 text-xs"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Branch Code</label>
                  <input
                    required
                    dir="ltr"
                    placeholder="DXB-JLT"
                    value={branchForm.code}
                    onChange={(e) => setBranchForm({ ...branchForm, code: e.target.value.toUpperCase() })}
                    className="w-full text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">{t("org.col.emirate")}</label>
                  <select
                    value={branchForm.emirate}
                    onChange={(e) => setBranchForm({ ...branchForm, emirate: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  >
                    {UAE_EMIRATES.map((em) => (
                      <option key={em} value={em}>
                        {em}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">{t("org.col.name")}</label>
                <input
                  required
                  placeholder="JLT Corporate Fleet Hub"
                  value={branchForm.name}
                  onChange={(e) => setBranchForm({ ...branchForm, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">{t("org.col.address")}</label>
                <input
                  required
                  placeholder="Cluster I, Jumeirah Lakes Towers, Dubai"
                  value={branchForm.address}
                  onChange={(e) => setBranchForm({ ...branchForm, address: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">{t("org.col.manager")}</label>
                  <input
                    value={branchForm.manager_name}
                    onChange={(e) => setBranchForm({ ...branchForm, manager_name: e.target.value })}
                    className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Phone</label>
                  <input
                    dir="ltr"
                    placeholder="+971 4 ..."
                    value={branchForm.phone}
                    onChange={(e) => setBranchForm({ ...branchForm, phone: e.target.value })}
                    className="w-full text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={createBranchMutation.isPending}
                className="w-full rounded-lg bg-gold-500 hover:bg-gold-400 py-2.5 text-xs font-semibold text-navy-950"
              >
                {t("org.modal.createBranch")}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Create Department Modal */}
      {showDeptModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-navy-900 p-6 shadow-2xl">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-sm font-semibold text-white">{t("org.modal.deptTitle")}</h3>
              <button onClick={() => setShowDeptModal(false)} className="text-slate-400 hover:text-white">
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
                createDeptMutation.mutate();
              }}
              className="space-y-3 text-xs"
            >
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-400 mb-1">Department Code</label>
                  <input
                    required
                    dir="ltr"
                    placeholder="AIOPS"
                    value={deptForm.code}
                    onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value.toUpperCase() })}
                    className="w-full text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">Cost Center</label>
                  <input
                    dir="ltr"
                    placeholder="CC-610"
                    value={deptForm.cost_center_code}
                    onChange={(e) => setDeptForm({ ...deptForm, cost_center_code: e.target.value })}
                    className="w-full text-start rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                  />
                </div>
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Department Name</label>
                <input
                  required
                  placeholder="AI Operations & Fleet Intelligence"
                  value={deptForm.name}
                  onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                />
              </div>
              <div>
                <label className="block text-slate-400 mb-1">Assigned Branch (Optional)</label>
                <select
                  value={deptForm.branch_id}
                  onChange={(e) => setDeptForm({ ...deptForm, branch_id: e.target.value })}
                  className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                >
                  <option value="">Company-wide Department</option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} — {b.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="submit"
                disabled={createDeptMutation.isPending}
                className="w-full rounded-lg bg-gold-500 hover:bg-gold-400 py-2.5 text-xs font-semibold text-navy-950"
              >
                {t("org.modal.createDept")}
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
