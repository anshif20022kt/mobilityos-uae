import { ArrowRight, Car, Lock, ShieldCheck, Sparkles, Users } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "../../app/LanguageContext";
import { LanguageToggleButton } from "../../components/ShellWidgets";
import { VehicleIllustration } from "../../components/VehicleIllustration";
import landingCarsData from "../../data/landingCars.json";
import { useBackendWarmup } from "../../lib/backendWarmup";

interface StaticLandingCar {
  id: string;
  slug: string;
  plate_number: string;
  make: string;
  model: string;
  year: number;
  category: string;
  daily_rate_aed: number;
  colour: string;
  seats: number;
  fuel_type: string;
  branch_code: string;
  emirate: string;
}

const ALL_CARS = landingCarsData as StaticLandingCar[];
const ROW_ONE_CARS = ALL_CARS.slice(0, Math.ceil(ALL_CARS.length / 2));
const ROW_TWO_CARS = ALL_CARS.slice(Math.ceil(ALL_CARS.length / 2));

export function LandingPage() {
  const { t, isRtl } = useLanguage();
  const navigate = useNavigate();
  const { serverStatus, publicConfig } = useBackendWarmup();
  const customerPortalEnabled = Boolean(publicConfig?.features?.customer_portal);

  const renderCarCard = (car: StaticLandingCar, keyPrefix: string) => (
    <button
      key={`${keyPrefix}-${car.id}`}
      type="button"
      onClick={() => navigate(`/customer/login?car=${encodeURIComponent(car.id)}`)}
      dir={isRtl ? "rtl" : "ltr"}
      className="group w-64 shrink-0 text-start rounded-2xl border border-slate-800/90 bg-navy-900/90 p-3.5 hover:border-gold-500/60 focus:outline-none focus:ring-2 focus:ring-gold-500/70 transition-colors shadow-lg"
    >
      <VehicleIllustration
        category={car.category}
        colour={car.colour}
        plateNumber={car.plate_number}
        model={car.model}
        slug={car.slug}
      />
      <div className="mt-3 flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="truncate text-sm font-bold text-white group-hover:text-gold-300 transition-colors">
            <bdi dir="ltr">
              {car.year} {car.make} {car.model}
            </bdi>
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[11px] text-slate-400">
            <span className="uppercase font-mono text-[10px] text-sky-300">{car.category}</span>
            <span>•</span>
            <span>{car.emirate}</span>
          </div>
        </div>
        <div className="shrink-0 rounded-lg border border-gold-500/30 bg-gold-500/10 px-2 py-1 text-end">
          <div className="font-mono text-xs font-bold text-gold-400">
            <bdi dir="ltr">{t("landing.perDay", { rate: car.daily_rate_aed })}</bdi>
          </div>
        </div>
      </div>
    </button>
  );

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="min-h-screen bg-navy-950 text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-slate-800/80 bg-navy-950/90 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-gradient-to-br from-gold-400 to-gold-600 text-navy-950 font-bold text-sm shadow-lg shadow-gold-500/20">
              M
            </div>
            <div>
              <div className="text-base font-bold tracking-wide text-slate-100">
                <bdi dir="ltr">
                  MOBILITYOS <span className="text-gold-400">UAE</span>
                </bdi>
              </div>
              <div className="hidden sm:block text-[11px] text-slate-400">{t("login.tagline")}</div>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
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
            <LanguageToggleButton />
          </div>
        </div>
      </header>

      {/* Main Split: Dual Car Marquees Left/Center + Admin/Customers Entry Right */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 lg:px-8 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        {/* Left & Centre: Hero Copy + Two Opposite-Moving Marquee Rows */}
        <section className="lg:col-span-8 space-y-6 min-w-0">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-500/30 bg-gold-500/10 px-3 py-1 text-[11px] font-medium text-gold-400">
              <Sparkles className="h-3.5 w-3.5" />
              {t("landing.heroBadge")}
            </span>
            <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-white leading-tight">
              {t("landing.heroTitle")}
            </h1>
            <p className="max-w-2xl text-sm text-slate-400 leading-relaxed">
              {t("landing.heroSubtitle")}
            </p>
          </div>

          {/* Seamless Dual Opposite-Direction Horizontal Marquee */}
          <div className="space-y-4" dir="ltr" aria-label="Featured UAE rental fleet showcase">
            <div className="marquee-viewport py-1">
              <div className="marquee-track marquee-track-ltr">
                {ROW_ONE_CARS.map((car) => renderCarCard(car, "r1a"))}
                {ROW_ONE_CARS.map((car) => renderCarCard(car, "r1b"))}
              </div>
            </div>
            <div className="marquee-viewport py-1">
              <div className="marquee-track marquee-track-rtl">
                {ROW_TWO_CARS.map((car) => renderCarCard(car, "r2a"))}
                {ROW_TWO_CARS.map((car) => renderCarCard(car, "r2b"))}
              </div>
            </div>
          </div>
        </section>

        {/* Right: Two Large Entry Cards ("Admin" and "Customers") */}
        <aside className="lg:col-span-4 space-y-4">
          <button
            type="button"
            onClick={() => navigate("/admin/login")}
            className="w-full text-start rounded-2xl border border-gold-500/40 bg-gradient-to-br from-navy-900 via-navy-900 to-navy-850 p-6 hover:border-gold-400 hover:shadow-xl hover:shadow-gold-500/10 focus:outline-none focus:ring-2 focus:ring-gold-500 transition-all group"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gold-500/15 border border-gold-500/30 text-gold-400">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <ArrowRight className="h-5 w-5 text-gold-400 group-hover:translate-x-1 rtl:rotate-180 rtl:group-hover:-translate-x-1 transition-transform" />
            </div>
            <h2 className="mt-4 text-xl font-bold text-white">{t("landing.adminTitle")}</h2>
            <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{t("landing.adminDesc")}</p>
            <div className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-gold-500 px-3.5 py-2 text-xs font-semibold text-navy-950">
              <Lock className="h-3.5 w-3.5" />
              {t("landing.adminCta")}
            </div>
          </button>

          <button
            type="button"
            disabled={!customerPortalEnabled}
            onClick={() => {
              if (customerPortalEnabled) navigate("/customer/login");
            }}
            className={`w-full text-start rounded-2xl border p-6 transition-all ${
              customerPortalEnabled
                ? "border-sky-500/40 bg-navy-900/90 hover:border-sky-400 focus:outline-none focus:ring-2 focus:ring-sky-500 cursor-pointer"
                : "border-slate-800 bg-navy-900/60 cursor-not-allowed opacity-90"
            }`}
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-500/15 border border-sky-500/30 text-sky-400">
                <Users className="h-6 w-6" />
              </div>
              {customerPortalEnabled ? (
                <ArrowRight className="h-5 w-5 text-sky-400 rtl:rotate-180" />
              ) : (
                <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  {t("landing.customersLaunchingSoon")}
                </span>
              )}
            </div>
            <h2 className="mt-4 text-xl font-bold text-white">{t("landing.customersTitle")}</h2>
            <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{t("landing.customersDesc")}</p>
            <div className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-300">
              <Car className="h-3.5 w-3.5 text-sky-400" />
              {customerPortalEnabled ? t("landing.customersCta") : t("landing.customersLaunchingSoon")}
            </div>
          </button>

          <div className="rounded-xl border border-slate-800/80 bg-navy-900/50 px-4 py-3 text-[11px] text-slate-400 leading-relaxed">
            {t("landing.synthDisclaimer")}
          </div>
        </aside>
      </main>
    </div>
  );
}
