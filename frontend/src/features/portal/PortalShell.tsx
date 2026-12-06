import { useEffect, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bell, Car, ClipboardList, Home, LogOut, ShieldAlert, Wrench } from "lucide-react";
import { NavLink, Navigate, useNavigate } from "react-router-dom";
import { useLanguage } from "../../app/LanguageContext";
import { LanguageToggleButton } from "../../components/ShellWidgets";
import { clearPortalSession, getPortalToken, getStoredPortalCustomer, portalRequest } from "./portalApi";
import { PortalAssistantWidget } from "./PortalAssistantWidget";

interface PortalNotification {
  id: string;
  reference_code: string;
  status: string;
  message: string;
}

export function PortalShell({ children }: { children: ReactNode }) {
  const { t, isRtl } = useLanguage();
  const navigate = useNavigate();
  const token = getPortalToken();
  const customer = getStoredPortalCustomer();

  const { data: notifications = [] } = useQuery({
    queryKey: ["portal-notifications"],
    queryFn: () => portalRequest<PortalNotification[]>("/portal/notifications"),
    enabled: Boolean(token),
    refetchInterval: 20000,
  });

  useEffect(() => {
    if (!token) {
      navigate("/customer/login", { replace: true });
    }
  }, [token, navigate]);

  if (!token) {
    return <Navigate to="/customer/login" replace />;
  }

  const navItems = [
    { to: "/portal", label: t("portal.nav.home"), icon: Home, end: true },
    { to: "/portal/cars", label: t("portal.nav.cars"), icon: Car },
    { to: "/portal/services", label: t("portal.nav.services"), icon: Wrench },
    { to: "/portal/maintenance", label: t("portal.nav.maintenance"), icon: ShieldAlert },
    { to: "/portal/enquiries", label: t("portal.nav.enquiries"), icon: ClipboardList },
  ];

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="min-h-screen bg-navy-950 text-slate-100 flex flex-col">
      <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-navy-950/95 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate("/portal")}
              className="flex items-center gap-2.5 text-start"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-gold-400 to-gold-600 text-navy-950 font-bold text-sm">
                M
              </div>
              <div>
                <div className="text-sm font-bold text-white">
                  <bdi dir="ltr">
                    MOBILITYOS <span className="text-gold-400">UAE</span>
                  </bdi>
                </div>
                <div className="text-[10px] text-slate-400">{t("portal.brandSub")}</div>
              </div>
            </button>
          </div>

          <nav className="hidden md:flex items-center gap-1" aria-label="Customer portal navigation">
            {navItems.map((item) => {
              const Icon = item.icon;
              return (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors ${
                      isActive
                        ? "bg-gold-500 text-navy-950 font-semibold"
                        : "text-slate-300 hover:bg-navy-900 hover:text-white"
                    }`
                  }
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{item.label}</span>
                  {item.to === "/portal/enquiries" && notifications.length > 0 && (
                    <span className="rounded-full bg-rose-500 px-1.5 text-[10px] font-bold text-white">
                      {notifications.length}
                    </span>
                  )}
                </NavLink>
              );
            })}
          </nav>

          <div className="flex items-center gap-2">
            {notifications.length > 0 && (
              <button
                type="button"
                onClick={() => navigate("/portal/enquiries")}
                className="inline-flex items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-300"
              >
                <Bell className="h-3 w-3" />
                <span>{notifications.length}</span>
              </button>
            )}
            <LanguageToggleButton />
            {customer && (
              <span className="hidden lg:inline text-[11px] font-mono text-slate-400">
                <bdi dir="ltr">{customer.email}</bdi>
              </span>
            )}
            <button
              type="button"
              onClick={() => {
                clearPortalSession();
                navigate("/");
              }}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-800 bg-navy-900 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-rose-400"
            >
              <LogOut className="h-3.5 w-3.5 rtl:rotate-180" />
              <span className="hidden sm:inline">{t("portal.nav.signOut")}</span>
            </button>
          </div>
        </div>

        {/* Mobile Nav Strip */}
        <div className="md:hidden border-t border-slate-800/80 px-3 py-2 flex items-center gap-1.5 overflow-x-auto">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-medium ${
                    isActive
                      ? "bg-gold-500 text-navy-950 font-semibold"
                      : "border border-slate-800 bg-navy-900 text-slate-300"
                  }`
                }
              >
                <Icon className="h-3 w-3" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 py-6 pb-20">
        {children}
      </main>

      <PortalAssistantWidget />
    </div>
  );
}
