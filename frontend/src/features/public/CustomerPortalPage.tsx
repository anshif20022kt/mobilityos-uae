import { ArrowLeft, MapPin, ShieldCheck, Users } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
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

const CARS = landingCarsData as StaticLandingCar[];

export function CustomerPortalPage() {
  const { t, isRtl } = useLanguage();
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { serverStatus, publicConfig } = useBackendWarmup();

  const carId = searchParams.get("car");
  const selectedCar = CARS.find((c) => c.id === carId) ?? CARS[0];
  const customerPortalEnabled = Boolean(publicConfig?.features?.customer_portal);

  const sampleSubtotal = selectedCar.daily_rate_aed * 3;
  const sampleVat = Math.round(sampleSubtotal * 0.05 * 100) / 100;
  const sampleTotal = sampleSubtotal + sampleVat;

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="min-h-screen bg-navy-950 text-slate-100 flex flex-col">
      <header className="border-b border-slate-800/80 bg-navy-950/90">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate("/")}
            className="inline-flex items-center gap-2 text-xs font-medium text-slate-300 hover:text-gold-400"
          >
            <ArrowLeft className="h-4 w-4 rtl:rotate-180" />
            {t("landing.backLanding")}
          </button>
          <div className="flex items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                serverStatus === "ready"
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/35 bg-amber-500/10 text-amber-300"
              }`}
            >
              {serverStatus === "ready" ? t("landing.serverReady") : t("landing.serverWaking")}
            </span>
            <LanguageToggleButton />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 sm:px-6 py-10 space-y-6">
        <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-6 sm:p-8 space-y-6 shadow-2xl">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 pb-4">
            <div>
              <div className="text-[11px] font-mono uppercase tracking-wider text-gold-400">
                {t("landing.customerPreviewTitle")}
              </div>
              <h1 className="mt-1 text-2xl font-bold text-white">
                <bdi dir="ltr">
                  {selectedCar.year} {selectedCar.make} {selectedCar.model}
                </bdi>
              </h1>
              <div className="mt-1 flex items-center gap-2 text-xs text-slate-400">
                <MapPin className="h-3.5 w-3.5 text-gold-400" />
                <span>
                  {selectedCar.emirate} (<bdi dir="ltr">{selectedCar.branch_code}</bdi>)
                </span>
                <span>•</span>
                <span>{selectedCar.colour}</span>
              </div>
            </div>
            {!customerPortalEnabled && (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-xs font-semibold text-amber-300">
                <Users className="h-3.5 w-3.5" />
                {t("landing.customersLaunchingSoon")}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
            <VehicleIllustration
              category={selectedCar.category}
              colour={selectedCar.colour}
              plateNumber={selectedCar.plate_number}
              model={selectedCar.model}
              slug={selectedCar.slug}
            />

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-slate-800 bg-navy-950/70 p-3">
                  <div className="text-slate-400">{t("rentals.avail.perDay")}</div>
                  <div className="mt-1 font-mono text-base font-bold text-gold-400">
                    <bdi dir="ltr">AED {selectedCar.daily_rate_aed}</bdi>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-800 bg-navy-950/70 p-3">
                  <div className="text-slate-400">{t("fleet.seatsCount", { count: selectedCar.seats })}</div>
                  <div className="mt-1 font-semibold text-white uppercase">{selectedCar.fuel_type}</div>
                </div>
              </div>

              <div className="rounded-xl border border-gold-500/30 bg-gold-500/5 p-4 text-xs space-y-1.5">
                <div className="font-semibold text-gold-300">3-Day UAE Sample Quote</div>
                <div className="flex justify-between text-slate-300">
                  <span>{t("rentals.avail.subtotal")}</span>
                  <bdi dir="ltr" className="font-mono">AED {sampleSubtotal}</bdi>
                </div>
                <div className="flex justify-between text-slate-400">
                  <span>{t("rentals.avail.vat5")}</span>
                  <bdi dir="ltr" className="font-mono">AED {sampleVat.toFixed(2)}</bdi>
                </div>
                <div className="flex justify-between border-t border-slate-800 pt-1.5 font-bold text-white">
                  <span>{t("rentals.avail.totalVat")}</span>
                  <bdi dir="ltr" className="font-mono text-gold-400">AED {sampleTotal.toFixed(2)}</bdi>
                </div>
                <div className="pt-1 text-[11px] text-slate-400">{t("landing.estVatNote")}</div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-4 text-xs">
            <span className="text-slate-400">{t("landing.synthDisclaimer")}</span>
            <button
              type="button"
              onClick={() => navigate("/admin/login")}
              className="inline-flex items-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-4 py-2 font-semibold text-navy-950"
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              {t("landing.adminCta")}
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
