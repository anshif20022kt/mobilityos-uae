import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AnimatedKpiCard } from "../components/AnimatedKpiCard";

describe("AnimatedKpiCard", () => {
  it("renders AED KPI value and Live DB provenance badge", () => {
    vi.stubGlobal(
      "matchMedia",
      vi.fn().mockImplementation(() => ({ matches: true }))
    );
    render(
      <AnimatedKpiCard
        kpi={{
          key: "rev",
          label: "Scoped Revenue",
          value: 450000,
          unit: "AED",
          formatted_value: "AED 450,000",
          delta_pct: 4.5,
          trend_direction: "up",
          data_origin: "live_postgresql",
        }}
      />
    );
    expect(screen.getByText("Scoped Revenue")).toBeInTheDocument();
    expect(screen.getByText("Live DB")).toBeInTheDocument();
    expect(screen.getByText("AED 450,000")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });
});
