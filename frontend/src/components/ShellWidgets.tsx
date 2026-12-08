import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { AlertCircle, AlertTriangle, Bell, Check, CheckCheck, Info, Languages, Search, Sparkles, X } from "lucide-react";
import { useAuth } from "../app/AuthContext";
import { useLanguage } from "../app/LanguageContext";
import { apiRequest } from "../lib/api";
import { StatusBadge } from "./StatusBadge";
import { useToast } from "./ToastContext";

interface SearchResultItem {
  category: "customer" | "vehicle" | "contract" | "invoice" | "document";
  id: string;
  title: string;
  subtitle: string;
  route: string;
  status: string;
}

interface SearchResponse {
  query: string;
  company_code: string;
  total: number;
  results: SearchResultItem[];
}

interface NotificationItem {
  id: string;
  type: string;
  severity: "critical" | "warning" | "info";
  title: string;
  detail: string;
  route: string;
  is_read?: boolean;
}

interface NotificationsResponse {
  company_code: string;
  total: number;
  unread_count?: number;
  items: NotificationItem[];
}

const CATEGORY_BADGE_MAP: Record<SearchResultItem["category"], string> = {
  customer: "bg-indigo-500/15 text-indigo-300 border-indigo-500/30",
  vehicle: "bg-emerald-500/15 text-emerald-300 border-emerald-500/30",
  contract: "bg-sky-500/15 text-sky-300 border-sky-500/30",
  invoice: "bg-amber-500/15 text-amber-300 border-amber-500/30",
  document: "bg-purple-500/15 text-purple-300 border-purple-500/30",
};

export function ReleaseVersionBadge() {
  const { t } = useLanguage();
  const { data } = useQuery({
    queryKey: ["health-live-version"],
    queryFn: async () => {
      try {
        return await apiRequest<{ version?: string; environment?: string }>("/public/config");
      } catch {
        return apiRequest<{ version?: string; environment?: string }>("/health/live");
      }
    },
    staleTime: 5 * 60 * 1000,
  });

  const version = data?.version ?? "2.1.0";

  return (
    <div className="flex items-center gap-2">
      <span>{t("shell.releaseLabel", { version })}</span>
      <span
        title="Loaded with synthetic UAE automotive demonstration records"
        className="hidden md:inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300"
      >
        <Sparkles className="h-2.5 w-2.5" />
        {t("shell.uaeDemo")}
      </span>
    </div>
  );
}

export function LanguageToggleButton() {
  const { lang, toggleLanguage } = useLanguage();
  return (
    <button
      type="button"
      onClick={toggleLanguage}
      aria-label={lang === "en" ? "EN / العربية — Switch interface to Arabic (RTL)" : "EN / العربية — Switch interface to English (LTR)"}
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-navy-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:border-slate-700 hover:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
    >
      <Languages className="h-3.5 w-3.5 text-gold-400 shrink-0" />
      <span className={lang === "en" ? "text-gold-400 font-semibold" : "text-slate-400"}>EN</span>
      <span className="text-slate-600">/</span>
      <span className={lang === "ar" ? "text-gold-400 font-semibold" : "text-slate-400"}>العربية</span>
    </button>
  );
}

export function GlobalSearchButton() {
  const { accessToken, companyId, branchId } = useAuth();
  const { t } = useLanguage();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedQuery(query.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      } else if (e.key === "Escape" && open) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const { data, isFetching } = useQuery({
    queryKey: ["global-search", companyId, branchId, debouncedQuery],
    queryFn: () =>
      apiRequest<SearchResponse>(
        `/search?q=${encodeURIComponent(debouncedQuery)}&limit=6`,
        { tenant: { accessToken, companyId, branchId } },
      ),
    enabled: Boolean(open && accessToken && companyId && debouncedQuery.length >= 2),
  });

  const results = data?.results ?? [];

  const handleSelect = (item: SearchResultItem) => {
    setOpen(false);
    setQuery("");
    navigate(item.route);
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t("search.aria")}
        className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-navy-900 px-2.5 py-1.5 text-xs text-slate-300 hover:border-slate-700 hover:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
      >
        <Search className="h-3.5 w-3.5 text-slate-400" />
        <span className="hidden md:inline">{t("search.button")}</span>
        <kbd dir="ltr" className="hidden sm:inline rounded border border-slate-700 bg-navy-950 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
          Ctrl+K
        </kbd>
      </button>

      {open && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("search.modalAria")}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/70 backdrop-blur-sm p-4 pt-16 sm:pt-24"
          onClick={() => setOpen(false)}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-slate-700 bg-navy-900 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-slate-800 px-4 py-3">
              <Search className="h-4 w-4 text-emerald-400 shrink-0" />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown" && results.length > 0) {
                    e.preventDefault();
                    setActiveIndex((prev) => (prev + 1) % results.length);
                  } else if (e.key === "ArrowUp" && results.length > 0) {
                    e.preventDefault();
                    setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
                  } else if (e.key === "Enter" && results[activeIndex]) {
                    e.preventDefault();
                    handleSelect(results[activeIndex]);
                  }
                }}
                placeholder={t("search.placeholder")}
                className="w-full bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none"
              />
              <button
                type="button"
                aria-label="Close global search"
                onClick={() => setOpen(false)}
                className="rounded p-1 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="max-h-80 overflow-y-auto p-2">
              {debouncedQuery.length < 2 ? (
                <p className="px-3 py-6 text-center text-xs text-slate-400">
                  {t("search.emptyPrompt")}
                </p>
              ) : isFetching ? (
                <p className="px-3 py-6 text-center text-xs text-slate-400">{t("search.searching")}</p>
              ) : results.length === 0 ? (
                <p className="px-3 py-6 text-center text-xs text-slate-400">
                  {t("search.noResults", { query: debouncedQuery })}
                </p>
              ) : (
                <div className="space-y-1">
                  {results.map((item, idx) => (
                    <button
                      key={`${item.category}-${item.id}`}
                      type="button"
                      onClick={() => handleSelect(item)}
                      className={`w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-start transition-colors ${
                        idx === activeIndex ? "bg-emerald-500/15 border border-emerald-500/30" : "hover:bg-navy-950/80 border border-transparent"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className={`rounded border px-1.5 py-0.5 text-[10px] font-mono uppercase ${CATEGORY_BADGE_MAP[item.category]}`}>
                            {t(`search.cat.${item.category}`, item.category)}
                          </span>
                          <span className="truncate text-xs font-semibold text-white">
                            <bdi dir="ltr">{item.title}</bdi>
                          </span>
                        </div>
                        <p className="truncate text-[11px] text-slate-400 mt-0.5">{item.subtitle}</p>
                      </div>
                      <StatusBadge status={item.status} />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center justify-between border-t border-slate-800 bg-navy-950/80 px-4 py-2 text-[10px] text-slate-500">
              <span>{t("search.footerScope")}</span>
              <span>{t("search.footerKeys")}</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

export function NotificationBell() {
  const { accessToken, companyId, branchId } = useAuth();
  const { t } = useLanguage();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const seenEnquiryIdsRef = useRef<Set<string> | null>(null);

  const { data } = useQuery({
    queryKey: ["workspace-notifications", companyId, branchId],
    queryFn: () =>
      apiRequest<NotificationsResponse>("/notifications", {
        tenant: { accessToken, companyId, branchId },
      }),
    enabled: Boolean(accessToken && companyId),
    refetchInterval: () => (typeof document !== "undefined" && document.visibilityState === "hidden" ? false : 15000),
  });

  const markReadMut = useMutation({
    mutationFn: (notifId: string) =>
      apiRequest(`/notifications/${encodeURIComponent(notifId)}/read`, {
        method: "POST",
        tenant: { accessToken, companyId, branchId },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["workspace-notifications"] });
    },
  });

  const markAllMut = useMutation({
    mutationFn: () =>
      apiRequest("/notifications/read-all", {
        method: "POST",
        tenant: { accessToken, companyId, branchId },
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["workspace-notifications"] });
    },
  });

  useEffect(() => {
    const list = data?.items ?? [];
    const alertItems = list.filter((i) => i.type === "portal_enquiry" || i.type === "overdue_rental");
    if (seenEnquiryIdsRef.current === null) {
      seenEnquiryIdsRef.current = new Set(alertItems.map((i) => i.id));
      return;
    }
    for (const item of alertItems) {
      if (!seenEnquiryIdsRef.current.has(item.id) && !item.is_read) {
        seenEnquiryIdsRef.current.add(item.id);
        showToast({ variant: item.severity === "critical" ? "warning" : "info", title: item.title, message: item.detail });
      }
    }
  }, [data, showToast]);

  useEffect(() => {
    const onOutsideClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onOutsideClick);
    window.addEventListener("keydown", onEsc);
    return () => {
      document.removeEventListener("mousedown", onOutsideClick);
      window.removeEventListener("keydown", onEsc);
    };
  }, []);

  const items = data?.items ?? [];
  const unreadCount = data?.unread_count ?? items.filter((i) => !i.is_read).length;
  const criticalCount = items.filter((i) => !i.is_read && i.severity === "critical").length;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label={t("notif.aria", { count: unreadCount })}
        className="relative inline-flex items-center justify-center rounded-lg border border-slate-800 bg-navy-900 p-2 text-slate-300 hover:border-slate-700 hover:text-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span
            dir="ltr"
            className={`absolute -top-1.5 -end-1.5 flex h-4 min-w-[16px] items-center justify-center rounded-full px-1 text-[10px] font-bold text-white ${
              criticalCount > 0 ? "bg-rose-500" : "bg-amber-500"
            }`}
          >
            {unreadCount > 9 ? "9+" : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="region"
          aria-label="Operations notifications"
          className="absolute end-0 mt-2 w-80 sm:w-96 rounded-xl border border-slate-700 bg-navy-900 shadow-2xl z-50 overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-slate-800 px-4 py-2.5 gap-2">
            <span className="text-xs font-semibold text-white">
              {t("notif.title", { count: unreadCount })}
            </span>
            <div className="flex items-center gap-2">
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => markAllMut.mutate()}
                  disabled={markAllMut.isPending}
                  className="inline-flex items-center gap-1 rounded border border-slate-700 bg-navy-950 px-2 py-0.5 text-[10px] text-gold-300 hover:border-gold-500/50"
                >
                  <CheckCheck className="h-3 w-3" />
                  {t("notif.markAllRead")}
                </button>
              )}
              <span dir="ltr" className="font-mono text-[10px] text-slate-400">{data?.company_code ?? ""}</span>
            </div>
          </div>
          <div className="max-h-80 overflow-y-auto divide-y divide-slate-800/80">
            {items.length === 0 ? (
              <p className="px-4 py-6 text-center text-xs text-slate-400">
                {t("notif.empty")}
              </p>
            ) : (
              items.map((item) => {
                const Icon =
                  item.severity === "critical"
                    ? AlertCircle
                    : item.severity === "warning"
                      ? AlertTriangle
                      : Info;
                const iconCls =
                  item.severity === "critical"
                    ? "text-rose-400"
                    : item.severity === "warning"
                      ? "text-amber-400"
                      : "text-sky-400";
                return (
                  <div
                    key={item.id}
                    className={`flex items-start gap-2 px-4 py-3 transition-colors ${
                      item.is_read ? "opacity-60" : "bg-navy-950/30"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        if (!item.is_read) markReadMut.mutate(item.id);
                        setOpen(false);
                        navigate(item.route);
                      }}
                      className="flex-1 flex items-start gap-2.5 text-start hover:text-gold-300"
                    >
                      <Icon className={`h-4 w-4 mt-0.5 shrink-0 ${iconCls}`} />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-medium text-white">{item.title}</p>
                        <p className="text-[11px] text-slate-400 mt-0.5">{item.detail}</p>
                      </div>
                    </button>
                    {!item.is_read && (
                      <button
                        type="button"
                        aria-label={`Mark ${item.title} read`}
                        onClick={() => markReadMut.mutate(item.id)}
                        className="rounded border border-slate-700 p-1 text-slate-400 hover:text-emerald-300"
                      >
                        <Check className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
