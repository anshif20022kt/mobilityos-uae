import React, { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import {
  Activity,
  BarChart3,
  Bot,
  Building2,
  Car,
  ChevronDown,
  FileCheck2,
  FileSpreadsheet,
  GitBranch,
  Inbox,
  Landmark,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageSearch,
  ShieldCheck,
  Users,
  Wrench,
  X,
} from "lucide-react";
import { useAuth } from "../app/AuthContext";
import { useLanguage } from "../app/LanguageContext";
import { GlobalSearchButton, LanguageToggleButton, NotificationBell, ReleaseVersionBadge } from "./ShellWidgets";

interface NavItem {
  label: string;
  labelKey: string;
  to: string;
  icon: React.ComponentType<{ className?: string }>;
  release: "R1" | "R2" | "R3" | "R4";
  activeInR1: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { label: "Executive Command", labelKey: "nav.commandCentre", to: "/", icon: LayoutDashboard, release: "R1", activeInR1: true },
  { label: "Analytics & Intelligence", labelKey: "nav.analytics", to: "/analytics", icon: BarChart3, release: "R1", activeInR1: true },
  { label: "Organization & Emirates", labelKey: "nav.organization", to: "/organization", icon: Building2, release: "R1", activeInR1: true },
  { label: "CRM & Intelligence", labelKey: "nav.crm", to: "/crm", icon: Activity, release: "R2", activeInR1: true },
  { label: "Fleet & Assets", labelKey: "nav.fleet", to: "/fleet", icon: Car, release: "R2", activeInR1: true },
  { label: "Rentals & Contracts", labelKey: "nav.rentals", to: "/rentals", icon: FileSpreadsheet, release: "R2", activeInR1: true },
  { label: "Finance & Odoo ERP", labelKey: "nav.finance", to: "/finance", icon: Landmark, release: "R2", activeInR1: true },
  { label: "Workshop & Service", labelKey: "nav.workshop", to: "/workshop", icon: Wrench, release: "R3", activeInR1: true },
  { label: "Procurement & Vendors", labelKey: "nav.procurement", to: "/procurement", icon: PackageSearch, release: "R3", activeInR1: true },
  { label: "HR & UAE Compliance", labelKey: "nav.hr", to: "/hr", icon: Users, release: "R1", activeInR1: true },
  { label: "Customer Desk", labelKey: "nav.customerDesk", to: "/customer-desk", icon: Inbox, release: "R4", activeInR1: true },
  { label: "Document OCR", labelKey: "nav.documents", to: "/documents", icon: FileCheck2, release: "R4", activeInR1: true },
  { label: "n8n Automation", labelKey: "nav.automation", to: "/automation", icon: GitBranch, release: "R3", activeInR1: true },
  { label: "AI BI & Agents", labelKey: "nav.aiAgents", to: "/ai-agents", icon: Bot, release: "R4", activeInR1: true },
  { label: "Security & Audit", labelKey: "nav.audit", to: "/audit", icon: ShieldCheck, release: "R1", activeInR1: true },
];

export function EnterpriseShell({ children }: { children: React.ReactNode }) {
  const { user, companyId, branchId, switchCompany, switchBranch, logout } = useAuth();
  const { t, isRtl } = useLanguage();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();

  if (!user) return null;

  const activeCompany =
    user.companies.find((c) => c.id === companyId) ?? user.companies[0];
  const branches = activeCompany?.branches ?? [];

  const sidebarContent = (
    <div className="flex h-full flex-col bg-navy-900 border-e border-slate-800/80">
      <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-800/80">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-gold-400 to-gold-600 text-navy-950 font-bold text-sm shadow-lg shadow-gold-500/15">
          M
        </div>
        <div>
          <div className="text-sm font-semibold tracking-wide text-slate-100">
            MOBILITYOS <span className="text-gold-400">UAE</span>
          </div>
          <div className="text-[11px] text-slate-400">{t("shell.groupName")}</div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        <div className="px-2 pb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          {t("nav.groupTitle")}
        </div>
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = location.pathname === item.to;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              onClick={() => setMobileMenuOpen(false)}
              className={`group flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                isActive
                  ? "bg-navy-800 text-gold-400 border border-gold-500/25 shadow-sm"
                  : item.activeInR1
                  ? "text-slate-300 hover:bg-navy-850 hover:text-white"
                  : "text-slate-500 hover:bg-navy-850/60 hover:text-slate-300"
              }`}
            >
              <span className="flex items-center gap-2.5 truncate">
                <Icon className={`h-4 w-4 shrink-0 ${isActive ? "text-gold-400" : ""}`} />
                <span className="truncate">{t(item.labelKey, item.label)}</span>
              </span>
              {!item.activeInR1 && (
                <span className="ms-2 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] font-mono text-slate-400">
                  {item.release}
                </span>
              )}
            </NavLink>
          );
        })}
      </div>

      <div className="border-t border-slate-800/80 p-3 bg-navy-950/60">
        <div className="rounded-lg border border-slate-800 bg-navy-900/90 p-3">
          <div className="text-xs font-semibold text-slate-100 truncate">{user.full_name}</div>
          <div className="text-[11px] text-slate-400 truncate">{user.job_title}</div>
          <div className="mt-2 flex items-center justify-between">
            <span className="inline-flex items-center rounded bg-gold-500/15 px-2 py-0.5 text-[10px] font-medium text-gold-400 border border-gold-500/25">
              {user.active_role_name}
            </span>
            <button
              onClick={() => logout()}
              className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-rose-400 transition-colors"
              title={t("shell.signOut")}
            >
              <LogOut className="h-3.5 w-3.5 rtl:rotate-180" />
              {t("shell.signOut")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="min-h-screen bg-navy-950 text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 fixed inset-y-0 start-0 z-30">
        {sidebarContent}
      </aside>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 h-full">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/60 backdrop-blur-sm"
            onClick={() => setMobileMenuOpen(false)}
          >
            <button
              aria-label={t("shell.closeMenu")}
              onClick={() => setMobileMenuOpen(false)}
              className="m-4 rounded-lg bg-navy-800 p-2 text-slate-200"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:ps-64 flex flex-col min-w-0">
        <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-navy-950/90 backdrop-blur-md">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3">
            <div className="flex items-center gap-3">
              <button
                aria-label={t("shell.openMenu")}
                onClick={() => setMobileMenuOpen(true)}
                className="lg:hidden rounded-lg border border-slate-800 bg-navy-900 p-2 text-slate-300"
              >
                <Menu className="h-4 w-4" />
              </button>
              <div className="hidden sm:flex items-center gap-2 text-xs text-slate-400">
                <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                <ReleaseVersionBadge />
                <span className="text-slate-700">|</span>
                <span className="font-mono text-slate-300">
                  <bdi dir="ltr">{activeCompany?.currency ?? "AED"}</bdi> • {t("shell.vatLabel")}{" "}
                  <bdi dir="ltr">{activeCompany?.vat_rate ?? 5}%</bdi>
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <GlobalSearchButton />
              <NotificationBell />
              <LanguageToggleButton />
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {/* Company Tenant Selector */}
              <div className="relative">
                <select
                  aria-label="Active Operating Company"
                  value={companyId ?? activeCompany?.id ?? ""}
                  onChange={(e) => switchCompany(e.target.value)}
                  className="appearance-none rounded-lg border border-slate-700/80 bg-navy-900 ps-3 pe-8 py-1.5 text-xs font-medium text-slate-100 focus:border-gold-500 focus:outline-none"
                >
                  {user.companies.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.code} — {c.name}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute end-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              </div>

              {/* Emirate Branch Scope Selector */}
              <div className="relative">
                <select
                  aria-label="Active Emirate Branch Scope"
                  value={branchId ?? ""}
                  onChange={(e) => switchBranch(e.target.value || null)}
                  className="appearance-none rounded-lg border border-slate-700/80 bg-navy-900 ps-3 pe-8 py-1.5 text-xs font-medium text-slate-200 focus:border-gold-500 focus:outline-none"
                >
                  <option value="">
                    {activeCompany?.scope_all_branches
                      ? t("shell.allBranches", { count: branches.length })
                      : t("shell.assignedBranches", { count: branches.length })}
                  </option>
                  {branches.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.code} • {b.emirate}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute end-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
