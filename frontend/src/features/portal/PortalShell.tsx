import { useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Car, Check, ClipboardList, Home, LogOut, ShieldAlert, Wrench } from "lucide-react";
import { NavLink, Navigate, useNavigate } from "react-router-dom";
import { useLanguage } from "../../app/LanguageContext";
import { LanguageToggleButton } from "../../components/ShellWidgets";
import { clearPortalSession, getPortalToken, getStoredPortalCustomer, portalRequest } from "./portalApi";
import { PortalAssistantWidget } from "./PortalAssistantWidget";

interface PortalNotification {
  id: string;
  type?: string;
  reference_code: string;
  status: string;
  message: string;
  message_ar?: string;
  updated_at?: string;
}

export function PortalShell({ children }: { children: ReactNode }) {
  const { t, lang, isRtl } = useLanguage();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const token = getPortalToken();
  const customer = getStoredPortalCustomer();
  const [notifOpen, setNotifOpen] = useState(false);
  const bellWrapRef = useRef<HTMLDivElement | null>(null);

  const { data: notifications = [] } = useQuery({
    queryKey: ["portal-notifications"],
    queryFn: () => portalRequest<PortalNotification[]>("/portal/notifications"),
    enabled: Boolean(token),
    refetchInterval: 20000,
  });

  const markAllMut = useMutation({
    mutationFn: () => portalRequest("/portal/notifications/mark-all-read", { method: "POST" }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["portal-notifications"] });
      await qc.invalidateQueries({ queryKey: ["portal-dashboard"] });
      await qc.invalidateQueries({ queryKey: ["portal-enquiries"] });
    },
  });

  const markSingleMut = useMutation({
    mutationFn: (id: string) => portalRequest(`/portal/enquiries/${id}/mark-read`, { method: "POST" }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["portal-notifications"] });
      await qc.invalidateQueries({ queryKey: ["portal-dashboard"] });
      await qc.invalidateQueries({ queryKey: ["portal-enquiries"] });
    },
  });

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (bellWrapRef.current && !bellWrapRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
    };
    window.addEventListener("mousedown", onOutside);
    return () => window.removeEventListener("mousedown", onOutside);
  }, []);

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
            <div ref={bellWrapRef} className="relative">
              <button
                type="button"
                aria-label={t("portal.dash.notifCenter")}
                onClick={() => setNotifOpen((p) => !p)}
                className={`relative inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  notifications.length > 0
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : "border-slate-800 bg-navy-900 text-slate-300 hover:text-white"
                }`}
              >
                <Bell className="h-3.5 w-3.5" />
                {notifications.length > 0 && <span>{notifications.length}</span>}
              </button>

              {notifOpen && (
                <div className="absolute end-0 mt-2 w-80 max-w-[90vw] rounded-2xl border border-slate-700 bg-navy-900 shadow-2xl z-50 overflow-hidden">
                  <div className="flex items-center justify-between border-b border-slate-800 px-3.5 py-2.5 text-xs">
                    <span className="font-semibold text-white">{t("portal.dash.notifCenter")}</span>
                    {notifications.some((n) => n.type !== "rental_alert") && (
                      <button
                        type="button"
                        onClick={() => markAllMut.mutate()}
                        className="inline-flex items-center gap-1 text-[11px] text-gold-400 hover:underline"
                      >
                        <Check className="h-3 w-3" /> {t("portal.dash.markAllRead")}
                      </button>
                    )}
                  </div>
                  <div className="max-h-72 overflow-y-auto divide-y divide-slate-800">
                    {notifications.length === 0 ? (
                      <div className="p-4 text-center text-[11px] text-slate-400">
                        {t("portal.dash.noNotifs")}
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div key={n.id} className="p-3 text-xs hover:bg-navy-850/60 space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[11px] font-bold text-gold-400">
                              <bdi dir="ltr">{n.reference_code}</bdi>
                            </span>
                            {n.type !== "rental_alert" && (
                              <button
                                type="button"
                                onClick={() => markSingleMut.mutate(n.id)}
                                className="text-[10px] text-emerald-300 hover:underline"
                              >
                                {t("portal.dash.markAllRead").split(" ")[0]}
                              </button>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              navigate(n.type === "rental_alert" ? "/portal" : "/portal/enquiries");
                            }}
                            className="text-start text-[11px] text-slate-200 hover:text-white block w-full"
                          >
                            {lang === "ar" && n.message_ar ? n.message_ar : n.message}
                          </button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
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
