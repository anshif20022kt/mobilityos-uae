import { ShieldAlert } from "lucide-react";
import { useLanguage } from "../app/LanguageContext";

interface AccessRestrictedCardProps {
  permission: string;
  title?: string;
}

export function AccessRestrictedCard({ permission, title }: AccessRestrictedCardProps) {
  const { t, isRtl } = useLanguage();

  return (
    <div
      dir={isRtl ? "rtl" : "ltr"}
      role="alert"
      data-testid="access-restricted-banner"
      className="rounded-xl border border-amber-500/35 bg-amber-500/10 p-6 text-amber-100 shadow-sm"
    >
      <div className="flex items-start gap-3">
        <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
        <div className="space-y-1.5">
          <h2 className="text-sm font-semibold text-amber-200">
            {title || t("rbac.restrictedTitle")}
          </h2>
          <p className="text-xs leading-relaxed text-amber-100/85">
            {t("rbac.restrictedDesc", { permission })}
          </p>
          <div className="pt-1 text-[11px] font-mono text-amber-300/90">
            {t("rbac.permissionCode")}: <bdi dir="ltr">{permission}</bdi>
          </div>
        </div>
      </div>
    </div>
  );
}
