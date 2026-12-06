import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Calendar,
  CheckCircle2,
  FileDown,
  Fuel,
  Gauge,
  MapPin,
  ShieldCheck,
  Users,
  Wrench,
  X,
  AlertTriangle,
} from "lucide-react";
import { API_BASE_URL, apiRequest } from "../../lib/api";
import { VehicleIllustration } from "../../components/VehicleIllustration";
import { useToast } from "../../components/ToastContext";
import { useLanguage } from "../../app/LanguageContext";
import type { AvailableVehicleItem, VehicleAvailabilityCalendarResponse } from "../../types/api";
import { downloadAuthorizedPdf } from "../../lib/validation";

interface CarDetailDrawerProps {
  vehicle: AvailableVehicleItem | null;
  startDate: string;
  endDate: string;
  tenant: { accessToken: string | null; companyId: string | null; branchId: string | null };
  canBook: boolean;
  onClose: () => void;
  onBookNow: (vehicle: AvailableVehicleItem) => void;
}

function getAvailabilityBadgeClass(state: AvailableVehicleItem["availability_state"]): string {
  switch (state) {
    case "available":
      return "border-emerald-500/40 bg-emerald-500/15 text-emerald-300";
    case "rented_until":
      return "border-amber-500/40 bg-amber-500/15 text-amber-300";
    case "in_workshop":
      return "border-sky-500/40 bg-sky-500/15 text-sky-300";
    default:
      return "border-rose-500/40 bg-rose-500/15 text-rose-300";
  }
}

export const CarDetailDrawer: React.FC<CarDetailDrawerProps> = ({
  vehicle,
  startDate,
  endDate,
  tenant,
  canBook,
  onClose,
  onBookNow,
}) => {
  const { t, isRtl } = useLanguage();
  const { showToast } = useToast();
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const { data: calendar, isLoading: calLoading } = useQuery({
    queryKey: ["vehicle-availability-calendar", vehicle?.id, tenant.companyId, tenant.branchId],
    queryFn: () =>
      apiRequest<VehicleAvailabilityCalendarResponse>(
        `/rentals/vehicles/${vehicle!.id}/availability-calendar?days=90`,
        { tenant },
      ),
    enabled: Boolean(vehicle?.id && tenant.accessToken && tenant.companyId),
  });

  if (!vehicle) return null;

  const stateLabel = (() => {
    if (vehicle.availability_state === "available") return t("rentals.avail.state.available");
    if (vehicle.availability_state === "rented_until") {
      return vehicle.next_available_date
        ? t("rentals.avail.state.rented_until", { date: vehicle.next_available_date })
        : t("rentals.avail.state.rented_active");
    }
    if (vehicle.availability_state === "in_workshop") return t("rentals.avail.state.in_workshop");
    return t("rentals.avail.state.not_rentable");
  })();

  const handleDownloadQuote = async () => {
    setDownloadingPdf(true);
    try {
      const qs = new URLSearchParams();
      if (startDate && endDate && endDate > startDate) {
        qs.set("start", startDate);
        qs.set("end", endDate);
      }
      const suffix = qs.toString() ? `?${qs.toString()}` : "";
      await downloadAuthorizedPdf(
        API_BASE_URL,
        `/rentals/vehicles/${vehicle.id}/quote-pdf${suffix}`,
        `Quote_${vehicle.plate_number.replace(/\s+/g, "_")}.pdf`,
        tenant,
      );
      showToast({
        variant: "success",
        title: t("rentals.avail.toastQuoteOk"),
        message: `${vehicle.year} ${vehicle.make} ${vehicle.model}`,
      });
    } catch (err) {
      showToast({
        variant: "error",
        title: t("rentals.avail.toastQuoteErr"),
        message: err instanceof Error ? err.message : "Failed to download quote PDF",
      });
    } finally {
      setDownloadingPdf(false);
    }
  };

  const dayColor = (st: "available" | "rented" | "in_workshop" | "not_rentable") => {
    if (st === "available") return "bg-emerald-500/80 hover:bg-emerald-400";
    if (st === "rented") return "bg-amber-500/85 hover:bg-amber-400";
    if (st === "in_workshop") return "bg-sky-500/85 hover:bg-sky-400";
    return "bg-rose-500/85 hover:bg-rose-400";
  };

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
      dir={isRtl ? "rtl" : "ltr"}
      role="dialog"
      aria-label={`${vehicle.make} ${vehicle.model} details`}
    >
      <div className="h-full w-full max-w-xl overflow-y-auto border-s border-slate-800 bg-navy-900 p-6 shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getAvailabilityBadgeClass(vehicle.availability_state)}`}>
                {vehicle.availability_state === "available" ? <CheckCircle2 className="h-3 w-3" /> : vehicle.availability_state === "in_workshop" ? <Wrench className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                <bdi dir="ltr">{stateLabel}</bdi>
              </span>
              <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
                <MapPin className="h-3 w-3 text-gold-400" />
                {vehicle.branch_name} (<bdi dir="ltr">{vehicle.branch_code}</bdi>)
              </span>
            </div>
            <h2 className="mt-2 text-lg font-bold text-white">
              <bdi dir="ltr">{vehicle.year} {vehicle.make} {vehicle.model}</bdi>
            </h2>
            <p className="text-xs text-slate-400">
              {vehicle.colour} • <bdi dir="ltr">{vehicle.plate_number}</bdi> • VIN <bdi dir="ltr" className="font-mono">{vehicle.vin}</bdi>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close drawer"
            className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:bg-navy-800 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <VehicleIllustration
          category={vehicle.canonical_category}
          colour={vehicle.colour}
          plateNumber={vehicle.plate_number}
          model={vehicle.model}
        />

        {vehicle.unavailable_reason && (
          <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200 flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-amber-400 shrink-0" />
            <span><bdi dir="ltr">{vehicle.unavailable_reason}</bdi></span>
          </div>
        )}

        {/* Rates Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="rounded-xl border border-slate-800 bg-navy-950/70 p-3">
            <div className="text-[11px] text-slate-400">{t("rentals.avail.perDay")}</div>
            <div className="mt-1 font-mono font-bold text-gold-400">
              <bdi dir="ltr">AED {Number(vehicle.daily_rate_aed).toLocaleString("en-AE")}</bdi>
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-navy-950/70 p-3">
            <div className="text-[11px] text-slate-400">{t("fleet.weeklyRate")}</div>
            <div className="mt-1 font-mono font-semibold text-white">
              <bdi dir="ltr">AED {Number(vehicle.weekly_rate_aed).toLocaleString("en-AE")}</bdi>
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-navy-950/70 p-3">
            <div className="text-[11px] text-slate-400">{t("fleet.monthlyRate")}</div>
            <div className="mt-1 font-mono font-semibold text-white">
              <bdi dir="ltr">AED {Number(vehicle.monthly_rate_aed).toLocaleString("en-AE")}</bdi>
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-navy-950/70 p-3">
            <div className="text-[11px] text-slate-400">{t("fleet.deposit")}</div>
            <div className="mt-1 font-mono font-semibold text-slate-200">
              <bdi dir="ltr">AED {Number(vehicle.deposit_aed).toLocaleString("en-AE")}</bdi>
            </div>
          </div>
        </div>

        {/* Spec & Compliance Grid */}
        <div className="grid grid-cols-2 gap-3 rounded-xl border border-slate-800 bg-navy-950/50 p-4 text-xs">
          <div className="flex items-center gap-2 text-slate-300">
            <Users className="h-3.5 w-3.5 text-gold-400" />
            <span>{t("fleet.seatsCount", { count: vehicle.seats })} • {t(`rentals.avail.trans.${vehicle.transmission}`)}</span>
          </div>
          <div className="flex items-center gap-2 text-slate-300">
            <Fuel className="h-3.5 w-3.5 text-gold-400" />
            <span>{t(`rentals.avail.fuel.${vehicle.fuel_type}`)}</span>
          </div>
          <div className="flex items-center gap-2 text-slate-300">
            <Gauge className="h-3.5 w-3.5 text-gold-400" />
            <span>{t("rentals.avail.mileageLimit")}: <bdi dir="ltr">{vehicle.mileage_limit_km_per_day} km/d</bdi></span>
          </div>
          <div className="flex items-center gap-2 text-slate-300">
            <ShieldCheck className="h-3.5 w-3.5 text-gold-400" />
            <span>{t("rentals.avail.salikTag")}: <bdi dir="ltr" className="font-mono">{vehicle.salik_tag || "N/A"}</bdi></span>
          </div>
          <div className="text-slate-400">
            {t("rentals.avail.mulkiyaExp")}: <bdi dir="ltr" className="font-mono text-slate-200">{vehicle.mulkiya_expiry}</bdi>
          </div>
          <div className="text-slate-400">
            {t("rentals.avail.insuranceExp")}: <bdi dir="ltr" className="font-mono text-slate-200">{vehicle.insurance_expiry}</bdi>
          </div>
        </div>

        {/* Features */}
        <div>
          <div className="text-xs font-semibold text-slate-300 mb-2">{t("rentals.avail.features")}</div>
          <div className="flex flex-wrap gap-1.5">
            {vehicle.features.map((feat) => (
              <span
                key={feat}
                className="rounded-md border border-slate-700 bg-navy-950 px-2 py-0.5 text-[11px] text-slate-200"
              >
                {feat}
              </span>
            ))}
          </div>
        </div>

        {/* Instant Quote Summary */}
        {vehicle.quote && (
          <div className="rounded-xl border border-gold-500/35 bg-gold-500/5 p-4 space-y-2 text-xs">
            <div className="font-semibold text-gold-300 flex items-center justify-between">
              <span>{t("rentals.avail.quoteSummary", { days: vehicle.quote.days })}</span>
              <bdi dir="ltr" className="font-mono text-[11px] text-slate-300">{startDate} → {endDate}</bdi>
            </div>
            <div className="flex justify-between text-slate-300">
              <span>{t("rentals.avail.subtotal")}</span>
              <bdi dir="ltr" className="font-mono">AED {Number(vehicle.quote.subtotal_aed).toLocaleString("en-AE")}</bdi>
            </div>
            <div className="flex justify-between text-slate-400">
              <span>{t("rentals.avail.vat5")}</span>
              <bdi dir="ltr" className="font-mono">AED {Number(vehicle.quote.vat_amount_aed).toLocaleString("en-AE")}</bdi>
            </div>
            <div className="flex justify-between border-t border-slate-800 pt-2 text-sm font-bold text-white">
              <span>{t("rentals.avail.totalVat")}</span>
              <bdi dir="ltr" className="font-mono text-gold-400">AED {Number(vehicle.quote.total_aed).toLocaleString("en-AE")}</bdi>
            </div>
            <div className="flex justify-between text-[11px] text-slate-400">
              <span>{t("rentals.avail.depositLabel")}</span>
              <bdi dir="ltr" className="font-mono">AED {Number(vehicle.quote.deposit_aed).toLocaleString("en-AE")}</bdi>
            </div>
          </div>
        )}

        {/* 90-Day Calendar Strip */}
        <div className="rounded-xl border border-slate-800 bg-navy-950/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
              <Calendar className="h-3.5 w-3.5 text-gold-400" />
              <span>{t("rentals.avail.calendar90")}</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs bg-emerald-500" />{t("rentals.avail.calLegendAvail")}</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs bg-amber-500" />{t("rentals.avail.calLegendRented")}</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs bg-sky-500" />{t("rentals.avail.calLegendWorkshop")}</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-xs bg-rose-500" />{t("rentals.avail.calLegendHold")}</span>
            </div>
          </div>
          {calLoading ? (
            <div className="h-14 animate-pulse rounded bg-slate-800/70" />
          ) : (
            <div className="grid grid-cols-15 gap-1" aria-label="90-day availability calendar grid">
              {(calendar?.days ?? []).map((entry) => (
                <div
                  key={entry.date}
                  title={`${entry.date}: ${entry.status}${entry.reason ? ` (${entry.reason})` : ""}`}
                  className={`h-3.5 w-full rounded-[3px] transition-colors ${dayColor(entry.status)}`}
                />
              ))}
            </div>
          )}
        </div>

        {/* Drawer Actions */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-800">
          <button
            type="button"
            disabled={downloadingPdf}
            onClick={() => void handleDownloadQuote()}
            className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-navy-950 px-3.5 py-2.5 text-xs font-semibold text-gold-300 hover:bg-navy-800 disabled:opacity-50"
          >
            <FileDown className="h-3.5 w-3.5" /> {t("rentals.avail.downloadQuote")}
          </button>
          {canBook && (
            <button
              type="button"
              disabled={vehicle.availability_state !== "available"}
              onClick={() => onBookNow(vehicle)}
              className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-gold-500 hover:bg-gold-400 px-3.5 py-2.5 text-xs font-semibold text-navy-950 disabled:opacity-45"
            >
              {t("rentals.avail.bookNow")}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
