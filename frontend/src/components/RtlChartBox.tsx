import type { CSSProperties, ReactNode } from "react";
import { useLanguage } from "../app/LanguageContext";

/**
 * Isolates Recharts SVG ResponsiveContainer inside dir="ltr" so axes, negative
 * sign ticks, and hover hit-testing behave accurately under Arabic RTL pages.
 */
export function RtlChartBox({
  children,
  className = "h-72 w-full",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div dir="ltr" className={className} data-chart-container="recharts">
      {children}
    </div>
  );
}

export function getRtlTooltipStyle(isRtl: boolean): CSSProperties {
  return {
    backgroundColor: "#060A13",
    borderColor: "#334155",
    borderRadius: "8px",
    fontSize: "12px",
    direction: isRtl ? "rtl" : "ltr",
    textAlign: isRtl ? "right" : "left",
  };
}

export function useChartTooltipStyle(): CSSProperties {
  const { isRtl } = useLanguage();
  return getRtlTooltipStyle(isRtl);
}
