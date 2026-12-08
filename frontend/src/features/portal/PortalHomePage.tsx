import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  CalendarClock,
  Car,
  ClipboardList,
  Clock,
  MessageSquare,
  RotateCw,
  ShieldAlert,
  Sparkles,
  Tag,
  Wrench,
  X,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useLanguage } from "../../app/LanguageContext";
import { RefreshStatusBar, usePageAutoRefresh } from "../../components/DataTableUtils";
import { RtlChartBox, getRtlTooltipStyle } from "../../components/RtlChartBox";
import { StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/ToastContext";
import { VehicleIllustration } from "../../components/VehicleIllustration";
import { ApiError } from "../../lib/api";
import { useBackendWarmup } from "../../lib/backendWarmup";
import { classifyVehicleCategory, getCategoryDisplayLabel } from "../../lib/vehicleCategories";
import type { PortalActiveRentalItem, PortalDashboardResponse } from "../../types/api";
import { PortalShell } from "./PortalShell";
import { portalRequest } from "./portalApi";

const STAGE_ORDER = ["received", "inspecting", "in_progress", "ready"] as const;

export function PortalHomePage() {
  const { t, lang, isRtl } = useLanguage();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const { publicConfig } = useBackendWarmup();

  const [extendTarget, setExtendTarget] = useState<PortalActiveRentalItem | null>(null);
  const [extendDate, setExtendDate] = useState("");
  const [extendNotes, setExtendNotes] = useState("");
  const [extendErr, setExtendErr] = useState<string | null>(null);

  const {
    data: dashboard,
    isLoading,
    refetch,
  } = useQuery({
    queryKey: ["portal-dashboard"],
    queryFn: () => portalRequest<PortalDashboardResponse>("/portal/dashboard"),
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetch(), 30000);

  const extendMut = useMutation({
    mutationFn: () =>
      portalRequest(`/portal/rentals/${extendTarget!.enquiry_id}/extend-request`, {
        method: "POST",
        body: JSON.stringify({ new_end_date: extendDate, notes: extendNotes || undefined }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["portal-dashboard"] });
      await qc.invalidateQueries({ queryKey: ["portal-enquiries"] });
      setExtendTarget(null);
      setExtendNotes("");
      setExtendErr(null);
      showToast({
        variant: "success",
        title: t("portal.dash.extendTitle"),
        message: lang === "ar" ? "تم إرسال طلب التمديد إلى مكتب خدمة العملاء للمراجعة." : "Extension request routed to Customer Desk for coordinator approval.",
      });
    },
    onError: (e) => {
      setExtendErr(e instanceof ApiError ? e.message : "Could not submit extension request");
    },
  });

  const waNumber = (publicConfig?.whatsapp_number || "971500000000").replace(/\D/g, "");
  const waText = encodeURIComponent(
    lang === "ar"
      ? "مرحباً فريق MOBILITYOS UAE، أود الاستفسار عن حجز سيارة أو خدمة صيانة."
      : "Hello MOBILITYOS UAE team, I would like assistance with a rental or service enquiry.",
  );
  const waUrl = `https://wa.me/${waNumber}?text=${waText}`;

  const loyalty = dashboard?.loyalty;
  const activeRentals = dashboard?.active_rentals ?? [];
  const upcomingRentals = dashboard?.upcoming_rentals ?? [];
  const pastRentals = dashboard?.past_rentals ?? [];
  const serviceTracker = dashboard?.service_tracker ?? [];
  const spendChart = dashboard?.spend_chart ?? [];
  const recommendedCars = dashboard?.recommended_cars ?? [];
  const seasonalOffers = dashboard?.seasonal_offers ?? [];
  const activityFeed = dashboard?.activity_feed ?? [];

  return (
    <PortalShell>
      <div className="space-y-6">
        {/* Welcome Hero + Loyalty Tier */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 rounded-2xl border border-slate-800 bg-gradient-to-br from-navy-900 via-navy-900 to-navy-850 p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
            <div className="space-y-2 max-w-xl">
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-gold-400">
                <span>{t("portal.brandSub")}</span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold text-white">{t("portal.home.heroTitle")}</h1>
              <p className="text-xs sm:text-sm text-slate-400 leading-relaxed">{t("portal.home.heroDesc")}</p>
              <RefreshStatusBar
                lastUpdated={lastUpdated}
                isRefreshing={isRefreshing}
                onRefresh={() => void triggerRefresh()}
              />
            </div>
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex shrink-0 items-center gap-2.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-4 py-3 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/25"
            >
              <MessageSquare className="h-4 w-4 text-emerald-400" />
              <div>
                <div>{t("portal.whatsapp.title")}</div>
                <div className="text-[10px] font-normal text-emerald-200/80">WhatsApp UAE Concierge</div>
              </div>
            </a>
          </div>

          <div className="lg:col-span-4 rounded-2xl border border-gold-500/30 bg-gradient-to-br from-gold-500/10 via-navy-900 to-navy-900 p-5 flex flex-col justify-between gap-3">
            {isLoading || !loyalty ? (
              <div className="space-y-2 animate-pulse">
                <div className="h-4 w-32 rounded bg-navy-800" />
                <div className="h-7 w-24 rounded bg-navy-800" />
                <div className="h-2 w-full rounded bg-navy-800" />
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-gold-300 flex items-center gap-1.5">
                      <Award className="h-3.5 w-3.5" />
                      {t("portal.dash.loyaltyTitle")}
                    </div>
                    <div className="mt-1 text-xl font-bold text-white">
                      {lang === "ar" ? loyalty.tier_ar : loyalty.tier}
                    </div>
                  </div>
                  <div className="rounded-lg border border-gold-500/30 bg-navy-950/70 px-2.5 py-1 text-xs font-mono font-bold text-gold-300">
                    <bdi dir="ltr">{t("portal.dash.points", { points: loyalty.points })}</bdi>
                  </div>
                </div>
                <div>
                  <div className="flex justify-between text-[10px] text-slate-400 mb-1">
                    <span>
                      <bdi dir="ltr">AED {loyalty.lifetime_spend_aed.toLocaleString("en-AE")}</bdi>
                    </span>
                    {loyalty.next_tier && (
                      <span>
                        → {lang === "ar" ? loyalty.next_tier_ar : loyalty.next_tier} (<bdi dir="ltr">{loyalty.next_tier_points}</bdi>)
                      </span>
                    )}
                  </div>
                  <div className="h-2 rounded-full bg-navy-950 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-gold-500 to-amber-300 transition-all"
                      style={{ width: `${loyalty.progress_pct}%` }}
                    />
                  </div>
                </div>
                <p className="text-[11px] text-slate-300 leading-snug">
                  {lang === "ar" ? loyalty.perks_ar : loyalty.perks_en}
                </p>
              </>
            )}
          </div>
        </div>

        {/* Live Active Rentals with Return Countdown & Extend */}
        {isLoading ? (
          <div className="h-32 animate-pulse rounded-2xl border border-slate-800 bg-navy-900" />
        ) : (
          activeRentals.length > 0 && (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <CalendarClock className="h-4 w-4 text-gold-400" />
                <h2>{t("portal.dash.activeRental")}</h2>
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {activeRentals.map((r) => (
                  <div
                    key={r.enquiry_id}
                    className={`rounded-2xl border p-5 flex flex-col sm:flex-row gap-4 justify-between ${
                      r.is_overdue
                        ? "border-rose-500/50 bg-rose-500/10"
                        : "border-emerald-500/35 bg-navy-900/95"
                    }`}
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="h-16 w-24 shrink-0 overflow-hidden rounded-xl border border-slate-800 bg-navy-950">
                        <VehicleIllustration slug={r.slug ?? undefined} model={r.vehicle_label} className="h-full w-full" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-gold-400">
                            <bdi dir="ltr">{r.contract_number || r.reference_code}</bdi>
                          </span>
                          <StatusBadge status={r.is_overdue ? "overdue" : "active"} />
                        </div>
                        <div className="mt-1 text-sm font-bold text-white truncate">{r.vehicle_label}</div>
                        <div className="text-[11px] text-slate-400">
                          <bdi dir="ltr">{r.plate_number || ""} • {r.start_date} → {r.end_date}</bdi>
                        </div>
                        <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-navy-950 px-2.5 py-0.5 text-[11px] font-mono">
                          <Clock className={`h-3 w-3 ${r.is_overdue ? "text-rose-400" : "text-emerald-400"}`} />
                          <span className={r.is_overdue ? "text-rose-300 font-semibold" : "text-emerald-300"}>
                            {r.is_overdue
                              ? `${t("portal.dash.overdueTag")} (AED ${r.estimated_late_fee_aed.toLocaleString("en-AE")})`
                              : t("portal.dash.daysLeft", {
                                  days: Math.max(0, r.days_remaining),
                                  hours: Math.max(0, r.hours_remaining % 24),
                                })}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-2 shrink-0">
                      <div className="text-end">
                        <div className="text-[10px] text-slate-400">AED</div>
                        <div className="font-mono text-sm font-bold text-white">
                          <bdi dir="ltr">{r.total_aed.toLocaleString("en-AE")}</bdi>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setExtendTarget(r);
                          const base = new Date(r.end_date);
                          base.setDate(base.getDate() + 2);
                          setExtendDate(base.toISOString().slice(0, 10));
                          setExtendErr(null);
                        }}
                        className="rounded-lg bg-gold-500 px-3 py-1.5 text-xs font-semibold text-navy-950 hover:bg-gold-400"
                      >
                        {t("portal.dash.extendBtn")}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )
        )}

        {/* Quick Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            {
              title: t("portal.nav.cars"),
              desc: lang === "ar"
                ? "استعراض الأسطول الخليجي مع الإضافات والضريبة 5%"
                : "GCC fleet availability, 5% VAT add-ons & calendar",
              icon: Car,
              route: "/portal/cars",
              color: "text-gold-400",
            },
            {
              title: t("portal.nav.services"),
              desc: lang === "ar"
                ? "10 باقات صيانة معتمدة بأسعار واضحة بالدرهم"
                : "10 UAE workshop packages with upfront AED pricing",
              icon: Wrench,
              route: "/portal/services",
              color: "text-sky-400",
            },
            {
              title: t("portal.nav.maintenance"),
              desc: lang === "ar"
                ? "صحة المركبات وتنبيهات انتهاء الملكية والتأمين"
                : "Service intervals, summer guide & My Garage Mulkiya alerts",
              icon: ShieldAlert,
              route: "/portal/maintenance",
              color: "text-emerald-400",
            },
          ].map((card) => {
            const Icon = card.icon;
            return (
              <button
                key={card.route}
                type="button"
                onClick={() => navigate(card.route)}
                className="text-start rounded-2xl border border-slate-800 bg-navy-900/90 p-5 hover:border-gold-500/50 transition-colors flex flex-col justify-between gap-4"
              >
                <div className="flex items-center justify-between">
                  <Icon className={`h-6 w-6 ${card.color}`} />
                  <ArrowRight className="h-4 w-4 text-slate-500 rtl:rotate-180" />
                </div>
                <div>
                  <div className="text-sm font-bold text-white">{card.title}</div>
                  <p className="mt-1 text-xs text-slate-400">{card.desc}</p>
                </div>
              </button>
            );
          })}
        </div>

        {/* Spend Chart + Smart Recommended Cars */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 rounded-2xl border border-slate-800 bg-navy-900/90 p-5 space-y-3">
            <h2 className="text-sm font-bold text-white">{t("portal.dash.spendChart")}</h2>
            {isLoading ? (
              <div className="h-56 animate-pulse rounded-xl bg-navy-950" />
            ) : (
              <RtlChartBox className="h-[230px]">
                <ResponsiveContainer width="100%" height={230}>
                  <BarChart data={spendChart}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                    <XAxis dataKey="month" stroke="#94a3b8" fontSize={11} />
                    <YAxis stroke="#94a3b8" fontSize={11} orientation={isRtl ? "right" : "left"} />
                    <Tooltip contentStyle={getRtlTooltipStyle(isRtl)} />
                    <Bar dataKey="rental_aed" name={t("portal.dash.rentalsSpend")} stackId="spend" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="service_aed" name={t("portal.dash.serviceSpend")} stackId="spend" fill="#38bdf8" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </RtlChartBox>
            )}
          </div>

          <div className="lg:col-span-6 rounded-2xl border border-slate-800 bg-navy-900/90 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-gold-400" />
                {t("portal.dash.recommended")}
              </h2>
              <button
                type="button"
                onClick={() => navigate("/portal/cars")}
                className="text-xs text-gold-400 hover:underline"
              >
                {t("portal.nav.cars")}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {recommendedCars.map((car) => (
                <button
                  key={car.vehicle_id}
                  type="button"
                  onClick={() => navigate(`/portal/cars?car=${car.vehicle_id}`)}
                  className="text-start rounded-xl border border-slate-800 bg-navy-950/75 p-3 hover:border-gold-500/50 transition-colors flex flex-col gap-2"
                >
                  <div className="overflow-hidden rounded-lg">
                    <VehicleIllustration slug={car.slug} category={car.category} model={`${car.make} ${car.model}`} />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-xs font-bold text-white truncate">
                      <bdi dir="ltr">{car.year} {car.make} {car.model}</bdi>
                    </div>
                    <span className="shrink-0 rounded-full border border-gold-500/35 bg-gold-500/10 px-2 py-0.5 text-[10px] font-semibold text-gold-300">
                      {getCategoryDisplayLabel(classifyVehicleCategory(car), lang)}
                    </span>
                  </div>
                  <div className="text-[10px] text-slate-400 line-clamp-1">
                    {lang === "ar" ? car.reason_ar : car.reason_en}
                  </div>
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-gold-400 font-semibold">
                      <bdi dir="ltr">AED {car.daily_rate_aed}/d</bdi>
                    </span>
                    <span className="text-slate-400">{car.branch_emirate}</span>
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Service Tracker & Upcoming / Past Rentals */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 rounded-2xl border border-slate-800 bg-navy-900/90 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-bold text-white flex items-center gap-2">
                <Wrench className="h-4 w-4 text-sky-400" />
                {t("portal.dash.serviceTracker")}
              </h2>
              <button
                type="button"
                onClick={() => navigate("/portal/services")}
                className="text-xs text-sky-400 hover:underline"
              >
                {t("portal.services.bookTitle")}
              </button>
            </div>
            {serviceTracker.length === 0 ? (
              <p className="text-xs text-slate-400">{t("portal.home.noEnquiries")}</p>
            ) : (
              <div className="space-y-3">
                {serviceTracker.slice(0, 3).map((srv) => {
                  const stageIdx = STAGE_ORDER.indexOf(srv.stage);
                  return (
                    <div key={srv.enquiry_id} className="rounded-xl border border-slate-800 bg-navy-950/80 p-3.5 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <span className="font-mono text-gold-400 font-semibold">
                            <bdi dir="ltr">{srv.reference_code}</bdi>
                          </span>{" "}
                          <span className="text-white font-semibold">
                            • {lang === "ar" ? srv.service_name_ar : srv.service_name_en}
                          </span>
                          <div className="text-[11px] text-slate-400 mt-0.5">
                            <bdi dir="ltr">{srv.vehicle_label} {srv.vehicle_plate ? `(${srv.vehicle_plate})` : ""}</bdi>
                          </div>
                        </div>
                        <StatusBadge status={srv.status} />
                      </div>
                      <div className="grid grid-cols-4 gap-1.5 text-[10px]">
                        {STAGE_ORDER.map((stage, idx) => (
                          <div
                            key={stage}
                            className={`rounded-md border px-2 py-1 text-center font-medium ${
                              idx <= stageIdx
                                ? "border-sky-500/40 bg-sky-500/15 text-sky-200"
                                : "border-slate-800 bg-navy-900 text-slate-500"
                            }`}
                          >
                            {t(`portal.dash.stage.${stage}`)}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="lg:col-span-6 rounded-2xl border border-slate-800 bg-navy-900/90 p-5 space-y-3">
            <h2 className="text-sm font-bold text-white flex items-center gap-2">
              <Car className="h-4 w-4 text-emerald-400" />
              {t("portal.dash.upcomingPast")}
            </h2>
            {upcomingRentals.length === 0 && pastRentals.length === 0 ? (
              <p className="text-xs text-slate-400">{t("portal.home.noEnquiries")}</p>
            ) : (
              <div className="space-y-2.5">
                {upcomingRentals.map((r) => (
                  <div key={r.enquiry_id} className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                          {t("portal.dash.upcoming")}
                        </span>
                        <span className="font-semibold text-white truncate">{r.vehicle_label}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        <bdi dir="ltr">{r.start_date} → {r.end_date} • AED {r.total_aed.toLocaleString("en-AE")}</bdi>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate("/portal/enquiries")}
                      className="shrink-0 rounded-lg border border-slate-700 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-navy-800"
                    >
                      {t("portal.nav.enquiries")}
                    </button>
                  </div>
                ))}
                {pastRentals.map((r) => (
                  <div key={r.enquiry_id} className="rounded-xl border border-slate-800 bg-navy-950/75 p-3 flex items-center justify-between gap-3 text-xs">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] text-slate-300">
                          {t("portal.dash.past")}
                        </span>
                        <span className="font-semibold text-white truncate">{r.vehicle_label}</span>
                      </div>
                      <div className="text-[11px] text-slate-400 mt-0.5">
                        <bdi dir="ltr">{r.start_date} → {r.end_date} • AED {r.total_aed.toLocaleString("en-AE")}</bdi>
                      </div>
                    </div>
                    {r.vehicle_id && (
                      <button
                        type="button"
                        onClick={() => navigate(`/portal/cars?car=${r.vehicle_id}`)}
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-gold-500/15 border border-gold-500/35 px-2.5 py-1 text-[11px] font-semibold text-gold-300 hover:bg-gold-500/25"
                      >
                        <RotateCw className="h-3 w-3" /> {t("portal.dash.quickRebook")}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* UAE Seasonal Offers */}
        <div className="space-y-3">
          <h2 className="text-sm font-bold text-white flex items-center gap-2">
            <Tag className="h-4 w-4 text-gold-400" />
            {t("portal.dash.seasonalOffers")}
          </h2>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {seasonalOffers.map((offer) => (
              <button
                key={offer.code}
                type="button"
                onClick={() => navigate(offer.cta_route)}
                className="text-start rounded-2xl border border-gold-500/25 bg-navy-900/90 p-4 hover:border-gold-400 transition-colors space-y-2"
              >
                <div className="flex items-center justify-between gap-2 text-[10px]">
                  <span className="rounded-full bg-gold-500/15 px-2 py-0.5 font-semibold text-gold-300">
                    {lang === "ar" ? offer.badge_ar : offer.badge_en}
                  </span>
                  <span className="font-mono font-bold text-emerald-300">
                    <bdi dir="ltr">{offer.discount_label}</bdi>
                  </span>
                </div>
                <div className="text-sm font-bold text-white">
                  {lang === "ar" ? offer.title_ar : offer.title_en}
                </div>
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  {lang === "ar" ? offer.subtitle_ar : offer.subtitle_en}
                </p>
              </button>
            ))}
          </div>
        </div>

        {/* Recent Activity Feed */}
        <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ClipboardList className="h-4 w-4 text-gold-400" />
              <span>{t("portal.dash.activityFeed")}</span>
            </div>
            <button
              type="button"
              onClick={() => navigate("/portal/enquiries")}
              className="text-xs font-medium text-gold-400 hover:underline"
            >
              {t("portal.nav.enquiries")} ({activityFeed.length})
            </button>
          </div>

          {activityFeed.length === 0 ? (
            <p className="text-xs text-slate-400">{t("portal.home.noEnquiries")}</p>
          ) : (
            <div className="divide-y divide-slate-800">
              {activityFeed.slice(0, 6).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.route)}
                  className="w-full py-3 flex items-center justify-between gap-3 text-start hover:bg-navy-850/40 px-2 rounded-lg"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-xs font-semibold text-white">
                      {item.kind === "alert" && <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" />}
                      <span className="truncate">{lang === "ar" ? item.title_ar : item.title_en}</span>
                    </div>
                    <div className="text-[11px] text-slate-400 truncate mt-0.5">{item.detail}</div>
                  </div>
                  <StatusBadge status={item.status} />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Rental Extension Modal */}
      {extendTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-700 bg-navy-900 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">{t("portal.dash.extendTitle")}</h3>
              <button type="button" onClick={() => setExtendTarget(null)} aria-label="Close">
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="rounded-lg border border-slate-800 bg-navy-950 p-3 text-xs text-slate-300">
              <div className="font-semibold text-white">{extendTarget.vehicle_label}</div>
              <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                <bdi dir="ltr">Current end date: {extendTarget.end_date}</bdi>
              </div>
            </div>
            {extendErr && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2.5 text-xs text-rose-300">
                {extendErr}
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                extendMut.mutate();
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label htmlFor="extend-new-date" className="block text-[11px] text-slate-300 mb-1">
                  {t("portal.dash.extendNewDate")}
                </label>
                <input
                  id="extend-new-date"
                  type="date"
                  dir="ltr"
                  required
                  min={extendTarget.end_date}
                  value={extendDate}
                  onChange={(e) => setExtendDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                />
              </div>
              <div>
                <label htmlFor="extend-notes" className="block text-[11px] text-slate-300 mb-1">
                  {t("portal.dash.extendNotes")}
                </label>
                <textarea
                  id="extend-notes"
                  rows={2}
                  value={extendNotes}
                  onChange={(e) => setExtendNotes(e.target.value)}
                  placeholder={t("portal.dash.extendNotes")}
                  className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white"
                />
              </div>
              <button
                type="submit"
                disabled={extendMut.isPending}
                className="w-full rounded-lg bg-gold-500 py-2.5 font-semibold text-navy-950 disabled:opacity-50"
              >
                {t("portal.dash.extendSubmit")}
              </button>
            </form>
          </div>
        </div>
      )}
    </PortalShell>
  );
}
