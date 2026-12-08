import React, { useState } from "react";
import { ArrowLeft, Loader2, ShieldCheck, Sparkles } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useLanguage } from "../../app/LanguageContext";
import { LanguageToggleButton } from "../../components/ShellWidgets";
import { VehicleIllustration } from "../../components/VehicleIllustration";
import landingCarsData from "../../data/landingCars.json";
import { ApiError } from "../../lib/api";
import { useBackendWarmup } from "../../lib/backendWarmup";
import type { PortalCustomer } from "../../types/api";
import { portalRequest, savePortalSession } from "./portalApi";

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

export function CustomerLoginPage() {
  const { t, isRtl } = useLanguage();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { serverStatus, ensureServerAwake } = useBackendWarmup();

  const carParam = searchParams.get("car");
  const categoryParam = searchParams.get("category");
  const startParam = searchParams.get("start");
  const endParam = searchParams.get("end");
  const selectedCar = carParam
    ? CARS.find((c) => c.id === carParam) ?? CARS[0]
    : categoryParam
      ? CARS.find((c) => c.category.toLowerCase() === categoryParam.toLowerCase()) ?? CARS[0]
      : CARS[0];

  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wakingSeconds, setWakingSeconds] = useState<number | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      if (serverStatus !== "ready") {
        setWakingSeconds(0);
        const awake = await ensureServerAwake({
          maxWaitMs: 90_000,
          retryMs: 2_500,
          onWaiting: (s) => setWakingSeconds(s),
        });
        setWakingSeconds(null);
        if (!awake) {
          setError(t("login.wakeFailed"));
          return;
        }
      }

      const res = await portalRequest<{
        access_token: string;
        customer: PortalCustomer;
      }>("/portal/login", {
        method: "POST",
        token: null,
        body: JSON.stringify({
          email: email.trim(),
          name: name.trim() || undefined,
          website: honeypot || undefined,
        }),
      });
      savePortalSession(res.access_token, res.customer);
      if (carParam || categoryParam || startParam || endParam) {
        const nextQs = new URLSearchParams();
        if (carParam) nextQs.set("car", carParam);
        if (categoryParam) nextQs.set("category", categoryParam);
        if (startParam) nextQs.set("start", startParam);
        if (endParam) nextQs.set("end", endParam);
        navigate(`/portal/cars?${nextQs.toString()}`, { replace: true });
      } else {
        navigate("/portal", { replace: true });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : t("login.unreachable"));
    } finally {
      setSubmitting(false);
      setWakingSeconds(null);
    }
  };

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="min-h-screen bg-navy-950 flex flex-col">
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
          <div className="flex items-center gap-2">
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

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 sm:px-6 py-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
        <div className="lg:col-span-6 space-y-5">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-500/30 bg-gold-500/10 px-3 py-1 text-[11px] font-medium text-gold-400">
            <Sparkles className="h-3.5 w-3.5" />
            {t("portal.brandSub")}
          </span>
          <h1 className="text-3xl font-bold text-white">{t("portal.login.title")}</h1>
          <p className="text-sm text-slate-400 leading-relaxed">{t("portal.login.subtitle")}</p>

          <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-5 space-y-3">
            <div className="text-[11px] font-mono uppercase tracking-wider text-gold-400">
              {carParam ? t("landing.selectedCarTitle") : t("landing.heroBadge")}
            </div>
            <VehicleIllustration
              category={selectedCar.category}
              colour={selectedCar.colour}
              plateNumber={selectedCar.plate_number}
              model={selectedCar.model}
              slug={selectedCar.slug}
            />
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">
                <bdi dir="ltr">
                  {selectedCar.year} {selectedCar.make} {selectedCar.model}
                </bdi>
              </span>
              <span className="font-mono font-bold text-gold-400">
                <bdi dir="ltr">{t("landing.perDay", { rate: selectedCar.daily_rate_aed })}</bdi>
              </span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-6">
          <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-7 shadow-2xl space-y-4">
            <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3.5 py-2.5 text-xs font-medium text-amber-200 flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0" />
              <span>{t("portal.login.demoNotice")}</span>
            </div>

            {wakingSeconds !== null && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200 flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin text-gold-400 shrink-0" />
                <span>
                  {t("login.wakingInline")} ({wakingSeconds}s)
                </span>
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <input
                type="text"
                tabIndex={-1}
                autoComplete="off"
                aria-hidden="true"
                value={honeypot}
                onChange={(e) => setHoneypot(e.target.value)}
                className="sr-only"
              />
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  {t("portal.login.email")}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="guest@example.ae"
                  className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-gold-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  {t("portal.login.name")}
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Layla Al Hashimi"
                  className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-gold-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-gradient-to-r from-gold-500 to-gold-600 py-2.5 text-sm font-semibold text-navy-950 hover:from-gold-400 hover:to-gold-500 disabled:opacity-60"
              >
                {submitting ? t("login.verifying") : t("portal.login.submit")}
              </button>
            </form>
          </div>
        </div>
      </main>
    </div>
  );
}
