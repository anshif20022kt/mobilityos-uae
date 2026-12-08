import { useState } from "react";
import { ArrowRight, Car, Camera, Lock, ShieldCheck, Users, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "../../app/LanguageContext";
import { LanguageToggleButton } from "../../components/ShellWidgets";
import landingCarsData from "../../data/landingCars.json";
import carPhotoCredits from "../../data/carPhotoCredits.json";
import { useBackendWarmup } from "../../lib/backendWarmup";
import { classifyVehicleCategory, type PrimaryVehicleCategory } from "../../lib/vehicleCategories";
import { CarShowcaseRow, type ShowcaseCarItem } from "./CarShowcaseRow";
import { LandingHeroShowcase } from "./LandingHeroShowcase";

const ALL_CARS = landingCarsData as ShowcaseCarItem[];

const ROW_COMPACT_SEDAN = ALL_CARS.filter((c) => {
  const cat = classifyVehicleCategory(c);
  return cat === "economy" || c.category.toLowerCase() === "ev";
});
const ROW_SUV_CROSSOVER = ALL_CARS.filter((c) => classifyVehicleCategory(c) === "suv");
const ROW_VAN_PICKUP_LUXURY = ALL_CARS.filter((c) => {
  const cat = classifyVehicleCategory(c);
  return cat === "vans_pickups" || (cat === "luxury" && c.category.toLowerCase() !== "ev");
});

export function LandingPage() {
  const { t, isRtl } = useLanguage();
  const navigate = useNavigate();
  const { serverStatus, publicConfig } = useBackendWarmup();
  const customerPortalEnabled = Boolean(publicConfig?.features?.customer_portal);
  const [creditsOpen, setCreditsOpen] = useState(false);

  const openCarInPortal = (carId: string) => {
    navigate(`/customer/login?car=${encodeURIComponent(carId)}`);
  };

  const openSearchInPortal = ({
    category,
    start,
    end,
  }: {
    category: PrimaryVehicleCategory;
    start: string;
    end: string;
  }) => {
    const qs = new URLSearchParams({ category, start, end });
    navigate(`/customer/login?${qs.toString()}`);
  };

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="min-h-screen bg-navy-950 text-slate-100 flex flex-col">
      {/* Top Bar: MOBILITYOS UAE left, Admin & Customers + status + language right */}
      <header className="sticky top-0 z-30 border-b border-slate-800/80 bg-navy-950/95 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-gold-400 to-gold-600 text-navy-950 font-bold text-sm shadow-lg shadow-gold-500/20">
              M
            </div>
            <div className="min-w-0">
              <div className="text-base font-bold tracking-wide text-slate-100 truncate">
                <bdi dir="ltr">
                  MOBILITYOS <span className="text-gold-400">UAE</span>
                </bdi>
              </div>
              <div className="hidden md:block text-[11px] text-slate-400 truncate">{t("login.tagline")}</div>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <span
              role="status"
              aria-live="polite"
              className={`hidden sm:inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                serverStatus === "ready"
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/35 bg-amber-500/10 text-amber-300"
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full ${
                  serverStatus === "ready" ? "bg-emerald-400" : "bg-amber-400 animate-pulse"
                }`}
              />
              {serverStatus === "ready" ? t("landing.serverReady") : t("landing.serverWaking")}
            </span>

            <LanguageToggleButton />

            <button
              type="button"
              onClick={() => navigate("/admin/login")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-3 py-1.5 text-xs font-semibold text-navy-950 focus:outline-none focus:ring-2 focus:ring-gold-400"
            >
              <Lock className="h-3.5 w-3.5" />
              <span>{t("landing.adminShort")}</span>
            </button>

            <button
              type="button"
              disabled={!customerPortalEnabled}
              onClick={() => {
                if (customerPortalEnabled) navigate("/customer/login");
              }}
              title={!customerPortalEnabled ? t("landing.customersLaunchingSoon") : undefined}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 sm:px-3 py-1.5 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-sky-500 ${
                customerPortalEnabled
                  ? "border-sky-500/50 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25"
                  : "border-slate-800 bg-navy-900/60 text-slate-400 cursor-not-allowed"
              }`}
            >
              <Users className="h-3.5 w-3.5 text-sky-400 shrink-0" />
              <span className="sm:hidden">{t("landing.customersShort")}</span>
              <span className="hidden sm:inline">
                {customerPortalEnabled ? t("landing.customersShort") : t("landing.customersLaunchingSoon")}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-6 sm:py-8 space-y-8">
        <div className="sm:hidden">
          <span
            role="status"
            aria-live="polite"
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
              serverStatus === "ready"
                ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                : "border-amber-500/35 bg-amber-500/10 text-amber-300"
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                serverStatus === "ready" ? "bg-emerald-400" : "bg-amber-400 animate-pulse"
              }`}
            />
            {serverStatus === "ready" ? t("landing.serverReady") : t("landing.serverWaking")}
          </span>
        </div>

        {/* Interactive Studio / 3D Hero Stage + Date & Class Search Strip */}
        <LandingHeroShowcase
          cars={ALL_CARS}
          onRentCar={openCarInPortal}
          onSearchBooking={openSearchInPortal}
        />

        {/* Dual Role Quick Entry Strip */}
        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <button
            type="button"
            onClick={() => navigate("/admin/login")}
            className="text-start rounded-2xl border border-gold-500/40 bg-gradient-to-br from-navy-900 via-navy-900 to-navy-850 p-4 hover:border-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-500 transition-all group flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gold-500/15 border border-gold-500/30 text-gold-400">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-white">{t("landing.adminTitle")}</div>
                <p className="mt-0.5 text-[11px] text-slate-400 truncate">{t("landing.adminCta")}</p>
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-gold-400 group-hover:translate-x-1 rtl:rotate-180 transition-transform shrink-0" />
          </button>

          <button
            type="button"
            disabled={!customerPortalEnabled}
            onClick={() => {
              if (customerPortalEnabled) navigate("/customer/login");
            }}
            className={`text-start rounded-2xl border p-4 transition-all flex items-center justify-between gap-4 ${
              customerPortalEnabled
                ? "border-sky-500/40 bg-navy-900/90 hover:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-500 cursor-pointer"
                : "border-slate-800 bg-navy-900/60 cursor-not-allowed opacity-90"
            }`}
          >
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400">
                <Users className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-sm font-bold text-white">{t("landing.customersTitle")}</div>
                <p className="mt-0.5 text-[11px] text-slate-300 inline-flex items-center gap-1 truncate">
                  <Car className="h-3.5 w-3.5 text-sky-400 shrink-0" />
                  <span>{customerPortalEnabled ? t("landing.customersCta") : t("landing.customersLaunchingSoon")}</span>
                </p>
              </div>
            </div>
            {customerPortalEnabled ? (
              <ArrowRight className="h-4 w-4 text-sky-400 rtl:rotate-180 shrink-0" />
            ) : (
              <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 shrink-0">
                {t("landing.customersLaunchingSoon")}
              </span>
            )}
          </button>
        </section>

        {/* Three Interactive Vehicle Rows Grouped by Size */}
        <div className="space-y-6">
          <div>
            <h2 className="text-lg sm:text-xl font-bold text-white">{t("hero.browseFleetTitle")}</h2>
            <p className="text-xs text-slate-400 mt-0.5">{t("hero.browseFleetSub")}</p>
          </div>
          <CarShowcaseRow
            rowKey="compact-sedan"
            title={t("landing.row1Title")}
            subtitle={t("landing.row1Sub")}
            cars={ROW_COMPACT_SEDAN}
            cardSize="compact"
            driftSpeed={0.45}
            onSelectCar={openCarInPortal}
          />
          <CarShowcaseRow
            rowKey="suv-crossover"
            title={t("landing.row2Title")}
            subtitle={t("landing.row2Sub")}
            cars={ROW_SUV_CROSSOVER}
            cardSize="medium"
            driftSpeed={0.35}
            onSelectCar={openCarInPortal}
          />
          <CarShowcaseRow
            rowKey="van-pickup-luxury"
            title={t("landing.row3Title")}
            subtitle={t("landing.row3Sub")}
            cars={ROW_VAN_PICKUP_LUXURY}
            cardSize="large"
            driftSpeed={0.3}
            onSelectCar={openCarInPortal}
          />
        </div>
      </main>

      {/* Footer with Synthetic Data Note & Photo Credits */}
      <footer className="border-t border-slate-800/80 bg-navy-950/90 py-4 px-4 sm:px-6 lg:px-8">
        <div className="mx-auto max-w-7xl flex flex-col sm:flex-row items-center justify-between gap-2 text-[11px] text-slate-400">
          <span>{t("landing.synthDisclaimer")}</span>
          <button
            type="button"
            onClick={() => setCreditsOpen(true)}
            className="inline-flex items-center gap-1.5 text-gold-400 hover:text-gold-300 focus:outline-none focus:underline"
          >
            <Camera className="h-3.5 w-3.5" />
            <span>{t("landing.photoCredits")}</span>
          </button>
        </div>
      </footer>

      {creditsOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("landing.photoCreditsTitle")}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
        >
          <div className="max-w-2xl w-full rounded-2xl border border-slate-700 bg-navy-900 p-5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
              <h3 className="text-sm font-bold text-white">{t("landing.photoCreditsTitle")}</h3>
              <button
                type="button"
                onClick={() => setCreditsOpen(false)}
                aria-label={t("landing.photoCreditsClose")}
                className="rounded-lg border border-slate-700 p-1 text-slate-300 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              Verified free-license photos cached locally under{" "}
              <code className="font-mono text-gold-300">/cars/&lt;slug&gt;.webp</code> (full table in{" "}
              <code className="font-mono text-sky-300">frontend/public/cars/CREDITS.md</code>):
            </p>
            <div className="max-h-72 overflow-y-auto rounded-xl border border-slate-800 bg-navy-950/80">
              <table className="w-full text-start text-[11px]">
                <thead className="sticky top-0 bg-navy-900 border-b border-slate-800 text-slate-400">
                  <tr>
                    <th className="py-2 px-3 text-start">Model</th>
                    <th className="py-2 px-3 text-start">Author</th>
                    <th className="py-2 px-3 text-start">License</th>
                    <th className="py-2 px-3 text-start">Adaptation</th>
                    <th className="py-2 px-3 text-end">Source</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/70">
                  {carPhotoCredits.map((c) => (
                    <tr key={c.slug}>
                      <td className="py-1.5 px-3 font-mono text-gold-300"><bdi dir="ltr">{c.slug}</bdi></td>
                      <td className="py-1.5 px-3 text-slate-300">{c.author}</td>
                      <td className="py-1.5 px-3 text-emerald-300 font-mono">{c.license}</td>
                      <td className="py-1.5 px-3 text-slate-400">
                        {"modified" in c && c.modified ? c.modified : "modified: background removed"}
                      </td>
                      <td className="py-1.5 px-3 text-end">
                        {c.source_url ? (
                          <a
                            href={c.source_url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-sky-400 hover:underline"
                          >
                            Wikimedia
                          </a>
                        ) : (
                          <span className="text-slate-500">Studio AI</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end pt-1">
              <button
                type="button"
                onClick={() => setCreditsOpen(false)}
                className="rounded-lg bg-gold-500 px-3.5 py-1.5 text-xs font-semibold text-navy-950 hover:bg-gold-400"
              >
                {t("landing.photoCreditsClose")}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
