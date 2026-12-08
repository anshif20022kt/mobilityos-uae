import React, { useState } from "react";
import { ArrowRight, Calendar, Loader2, ShieldCheck, Sparkles, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "../../app/LanguageContext";
import { VehicleIllustration } from "../../components/VehicleIllustration";
import { ApiError } from "../../lib/api";
import { useBackendWarmup } from "../../lib/backendWarmup";
import type { PrimaryVehicleCategory } from "../../lib/vehicleCategories";
import type { PortalCustomer } from "../../types/api";
import { portalRequest, savePortalSession } from "../portal/portalApi";
import type { ShowcaseCarItem } from "./CarShowcaseRow";

export interface InlineSearchFilter {
  category: PrimaryVehicleCategory;
  start: string;
  end: string;
}

interface InlineCustomerSignInCardProps {
  selectedCar: ShowcaseCarItem | null;
  searchFilter: InlineSearchFilter | null;
  onClearCar: () => void;
  onClearSearchFilter: () => void;
  cardRef?: React.RefObject<HTMLElement | null>;
  emailInputRef?: React.RefObject<HTMLInputElement | null>;
}

export function InlineCustomerSignInCard({
  selectedCar,
  searchFilter,
  onClearCar,
  onClearSearchFilter,
  cardRef,
  emailInputRef,
}: InlineCustomerSignInCardProps) {
  const { t } = useLanguage();
  const navigate = useNavigate();
  const { serverStatus, publicConfig, ensureServerAwake } = useBackendWarmup();

  const portalExplicitlyDisabled =
    publicConfig !== null && publicConfig.features?.customer_portal === false;

  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [honeypot, setHoneypot] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [wakingSeconds, setWakingSeconds] = useState<number | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (portalExplicitlyDisabled) return;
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

      if (selectedCar || searchFilter) {
        const qs = new URLSearchParams();
        if (selectedCar) qs.set("car", selectedCar.id);
        if (searchFilter) {
          qs.set("category", searchFilter.category);
          qs.set("start", searchFilter.start);
          qs.set("end", searchFilter.end);
        }
        navigate(`/portal/cars?${qs.toString()}`, { replace: true });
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
    <section
      ref={cardRef as React.RefObject<HTMLElement>}
      id="inline-customer-signin"
      data-testid="landing-inline-customer-signin"
      aria-label={t("landing.inlineSignIn.title")}
      className="rounded-3xl border border-sky-500/30 bg-gradient-to-br from-navy-900/95 via-navy-900/90 to-navy-950 p-5 sm:p-6 shadow-2xl space-y-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <div className="inline-flex items-center gap-1.5 rounded-full border border-sky-500/35 bg-sky-500/10 px-2.5 py-0.5 text-[11px] font-semibold text-sky-300">
            <Sparkles className="h-3 w-3" />
            <span>{t("landing.inlineSignIn.badge")}</span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-white">{t("landing.inlineSignIn.title")}</h2>
          <p className="text-xs text-slate-400 max-w-2xl">{t("landing.inlineSignIn.subtitle")}</p>
        </div>

        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-[11px] font-medium text-amber-200 flex items-center gap-2 max-w-md">
          <ShieldCheck className="h-4 w-4 text-amber-400 shrink-0" />
          <span>{t("portal.login.demoNotice")}</span>
        </div>
      </div>

      {/* Selected Car or Search Filter Preview Banner */}
      {(selectedCar || searchFilter) && (
        <div
          data-testid="inline-signin-selection-preview"
          className="rounded-2xl border border-gold-500/40 bg-navy-950/90 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
        >
          {selectedCar ? (
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-28 sm:w-36 shrink-0 rounded-xl overflow-hidden border border-slate-800 bg-navy-900">
                <VehicleIllustration
                  category={selectedCar.category}
                  colour={selectedCar.colour}
                  plateNumber={selectedCar.plate_number}
                  model={selectedCar.model}
                  slug={selectedCar.slug}
                />
              </div>
              <div className="min-w-0 space-y-1">
                <div className="text-[10px] font-mono uppercase tracking-wider text-gold-400">
                  {t("landing.inlineSignIn.selectedBadge")}
                </div>
                <div className="text-sm font-bold text-white truncate">
                  <bdi dir="ltr">
                    {selectedCar.year} {selectedCar.make} {selectedCar.model}
                  </bdi>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-mono font-semibold text-gold-300">
                    <bdi dir="ltr">{t("landing.perDay", { rate: selectedCar.daily_rate_aed })}</bdi>
                  </span>
                  <span className="text-slate-500">•</span>
                  <span className="text-slate-300">{selectedCar.emirate}</span>
                  <span className="text-slate-500">•</span>
                  <span className="font-mono text-[11px] text-slate-400">
                    <bdi dir="ltr">{selectedCar.plate_number}</bdi>
                  </span>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 text-xs text-slate-200">
              <Calendar className="h-4 w-4 text-gold-400 shrink-0" />
              <span className="font-semibold text-gold-300">{t("landing.inlineSignIn.filterReady")}:</span>
              <span className="uppercase font-mono text-sky-300">{searchFilter?.category}</span>
              <bdi dir="ltr" className="font-mono text-slate-300">
                {searchFilter?.start} → {searchFilter?.end}
              </bdi>
            </div>
          )}

          <button
            type="button"
            onClick={() => {
              onClearCar();
              onClearSearchFilter();
            }}
            data-testid="inline-signin-clear-selection"
            className="self-start sm:self-center inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-navy-900 px-2.5 py-1 text-[11px] font-medium text-slate-300 hover:text-white hover:border-slate-500 shrink-0"
          >
            <X className="h-3.5 w-3.5" />
            <span>{t("landing.inlineSignIn.clearCar")}</span>
          </button>
        </div>
      )}

      {portalExplicitlyDisabled && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-300">
          {t("landing.customersLaunchingSoon")}
        </div>
      )}

      {wakingSeconds !== null && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200 flex items-center gap-2">
          <Loader2 className="h-4 w-4 animate-spin text-gold-400 shrink-0" />
          <span>
            {t("login.wakingInline")} ({wakingSeconds}s)
          </span>
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
      >
        <input
          type="text"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          value={honeypot}
          onChange={(e) => setHoneypot(e.target.value)}
          className="sr-only"
        />

        <div className="md:col-span-5">
          <label
            htmlFor="landing-customer-email"
            className="block text-[11px] font-medium text-slate-300 mb-1"
          >
            {t("portal.login.email")}
          </label>
          <input
            ref={emailInputRef as React.RefObject<HTMLInputElement>}
            id="landing-customer-email"
            type="email"
            dir="ltr"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="guest@example.ae"
            className="w-full rounded-xl border border-slate-700 bg-navy-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-gold-500 focus:outline-none"
          />
        </div>

        <div className="md:col-span-4">
          <label
            htmlFor="landing-customer-name"
            className="block text-[11px] font-medium text-slate-300 mb-1"
          >
            {t("portal.login.name")}
          </label>
          <input
            id="landing-customer-name"
            type="text"
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Layla Al Hashimi"
            className="w-full rounded-xl border border-slate-700 bg-navy-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-gold-500 focus:outline-none"
          />
        </div>

        <div className="md:col-span-3">
          <button
            type="submit"
            disabled={submitting || portalExplicitlyDisabled}
            data-testid="inline-customer-submit"
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-gold-500 to-gold-600 hover:from-gold-400 hover:to-gold-500 px-4 py-2.5 text-sm font-semibold text-navy-950 disabled:opacity-60 shadow-lg shadow-gold-500/15 transition-all"
          >
            <span>{submitting ? t("login.verifying") : t("landing.inlineSignIn.submit")}</span>
            <ArrowRight className="h-4 w-4 rtl:rotate-180 shrink-0" />
          </button>
        </div>
      </form>
    </section>
  );
}
