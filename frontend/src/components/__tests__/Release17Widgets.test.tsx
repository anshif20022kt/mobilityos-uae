import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GlobalSearchButton } from "../ShellWidgets";
import { DataQualityBadge, StatusBadge } from "../StatusBadge";
import { ToastProvider, useToast } from "../ToastContext";
import {
  detectLowQualityText,
  validateEmiratesId,
  validateUaePlate,
  validateUaePhone,
  validateUaeTrn,
} from "../../lib/validation";

vi.mock("../../app/AuthContext", () => ({
  useAuth: () => ({
    accessToken: "test-token",
    companyId: "comp-1",
    branchId: null,
  }),
}));

function ToastTriggerHarness() {
  const { showToast } = useToast();
  return (
    <button
      type="button"
      onClick={() =>
        showToast({
          variant: "success",
          title: "Document verified",
          message: "DOC-0010 is now verified.",
        })
      }
    >
      Trigger Toast
    </button>
  );
}

describe("Release 1.7 UI Components & UAE Validators", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows and dismisses toast notifications", async () => {
    render(
      <ToastProvider>
        <ToastTriggerHarness />
      </ToastProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Trigger Toast" }));
    expect(screen.getByText("Document verified")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("Dismiss notification"));
    await waitFor(() => {
      expect(screen.queryByText("Document verified")).not.toBeInTheDocument();
    });
  });

  it("validates Emirates ID, 15-digit TRN, UAE phone, UAE plates, and flags test data", () => {
    expect(validateEmiratesId("784-1990-1234567-1")).toBeNull();
    expect(validateEmiratesId("123-456")).not.toBeNull();
    expect(validateUaeTrn("100234567890003")).toBeNull();
    expect(validateUaeTrn("12345")).not.toBeNull();
    expect(validateUaePhone("+971501234567")).toBeNull();
    expect(validateUaePhone("+44123456789")).not.toBeNull();
    expect(validateUaePlate("DXB-A-48210")).toBeNull();
    expect(validateUaePlate("XYZ-1")).not.toBeNull();
    expect(detectLowQualityText("111", "Trade Licence")).toContain("placeholder/test");
    expect(detectLowQualityText("DED-774920", "Trade Licence")).toBeNull();

    render(
      <div>
        <StatusBadge status="verified" />
        <DataQualityBadge reason="Placeholder value 111" />
      </div>,
    );
    expect(screen.getByText(/verified/i)).toBeInTheDocument();
    expect(screen.getByText("Test / Review Data")).toBeInTheDocument();
  });

  it("opens GlobalSearchButton via Ctrl+K and displays RBAC-scoped matches", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            query: "Patrol",
            company_code: "ANPM",
            total: 1,
            results: [
              {
                category: "vehicle",
                id: "veh-1",
                title: "DXB-A-48210 — Nissan Patrol",
                subtitle: "2024 • 18,400 km",
                route: "/fleet",
                status: "available",
              },
            ],
          }),
          { status: 200 },
        ),
      ),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <GlobalSearchButton />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = await screen.findByPlaceholderText(/search customers/i);
    fireEvent.change(input, { target: { value: "Patrol" } });

    await waitFor(() => {
      expect(screen.getByText("DXB-A-48210 — Nissan Patrol")).toBeInTheDocument();
    });
  });
});
