import { useQuery } from "@tanstack/react-query";
import { ArrowRight, Car, ClipboardList, MessageSquare, ShieldAlert, Wrench } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useLanguage } from "../../app/LanguageContext";
import { StatusBadge } from "../../components/StatusBadge";
import { useBackendWarmup } from "../../lib/backendWarmup";
import type { PortalEnquiry } from "../../types/api";
import { PortalShell } from "./PortalShell";
import { portalRequest } from "./portalApi";

export function PortalHomePage() {
  const { t, lang } = useLanguage();
  const navigate = useNavigate();
  const { publicConfig } = useBackendWarmup();

  const { data: enquiries = [] } = useQuery({
    queryKey: ["portal-enquiries"],
    queryFn: () => portalRequest<PortalEnquiry[]>("/portal/enquiries"),
  });

  const waNumber = (publicConfig?.whatsapp_number || "971500000000").replace(/\D/g, "");
  const waText = encodeURIComponent(
    lang === "ar"
      ? "مرحباً فريق MOBILITYOS UAE، أود الاستفسار عن حجز سيارة أو خدمة صيانة."
      : "Hello MOBILITYOS UAE team, I would like assistance with a rental or service enquiry.",
  );
  const waUrl = `https://wa.me/${waNumber}?text=${waText}`;
  const activeEnquiries = enquiries.filter((e) => !["completed", "declined"].includes(e.status));

  return (
    <PortalShell>
      <div className="space-y-6">
        <div className="rounded-2xl border border-slate-800 bg-gradient-to-br from-navy-900 via-navy-900 to-navy-850 p-6 sm:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2 max-w-2xl">
            <div className="text-[11px] font-mono uppercase tracking-wider text-gold-400">
              {t("portal.brandSub")}
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-white">{t("portal.home.heroTitle")}</h1>
            <p className="text-sm text-slate-400 leading-relaxed">{t("portal.home.heroDesc")}</p>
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

        {/* Quick Actions */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {[
            {
              title: t("portal.nav.cars"),
              desc: "GCC fleet availability, 5% VAT add-ons & 90-day calendar",
              icon: Car,
              route: "/portal/cars",
              color: "text-gold-400",
            },
            {
              title: t("portal.nav.services"),
              desc: "10 UAE workshop packages with upfront AED pricing",
              icon: Wrench,
              route: "/portal/services",
              color: "text-sky-400",
            },
            {
              title: t("portal.nav.maintenance"),
              desc: "Service intervals, summer guide & My Garage Mulkiya alerts",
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

        {/* My Active Enquiries */}
        <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-semibold text-white">
              <ClipboardList className="h-4 w-4 text-gold-400" />
              <span>{t("portal.home.activeEnquiries")}</span>
            </div>
            <button
              type="button"
              onClick={() => navigate("/portal/enquiries")}
              className="text-xs font-medium text-gold-400 hover:underline"
            >
              View all ({enquiries.length})
            </button>
          </div>

          {activeEnquiries.length === 0 ? (
            <p className="text-xs text-slate-400">{t("portal.home.noEnquiries")}</p>
          ) : (
            <div className="divide-y divide-slate-800">
              {activeEnquiries.slice(0, 5).map((enq) => (
                <button
                  key={enq.id}
                  type="button"
                  onClick={() => navigate("/portal/enquiries")}
                  className="w-full py-3 flex items-center justify-between gap-3 text-start hover:bg-navy-850/40 px-2 rounded-lg"
                >
                  <div>
                    <div className="text-xs font-semibold text-white">
                      <bdi dir="ltr">{enq.reference_code}</bdi> • {enq.vehicle_label || enq.service_type || enq.enquiry_type}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {enq.branch_name || enq.branch_code} {enq.start_date ? `• ${enq.start_date} → ${enq.end_date}` : ""}
                    </div>
                  </div>
                  <StatusBadge status={enq.status} />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </PortalShell>
  );
}
