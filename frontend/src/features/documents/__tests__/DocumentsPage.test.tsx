import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "../../../components/ToastContext";
import { DocumentsPage } from "../DocumentsPage";

vi.mock("../../../app/AuthContext", () => ({
  useAuth: () => ({
    accessToken: "test-token",
    companyId: "comp-1",
    branchId: "branch-1",
    hasPermission: () => true,
  }),
}));

describe("DocumentsPage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders searchable Documents table, filters records, and opens Extracted Fields drawer", async () => {
    const mockDocs = [
      {
        id: "doc-1",
        doc_number: "DOC-0010",
        doc_type: "vendor_invoice",
        title: "Al Futtaim Parts Invoice",
        file_name: "futtaim.pdf",
        branch_code: "DXB-HQ",
        uploaded_by: "khalid.alnuaimi@alnoor.ae",
        status: "flagged",
        confidence_score: 0.91,
        extracted_fields: { trn: "100234567890003", vat_aed: 500 },
        missing_fields: [],
        mismatches: ["Invoice total AED 10900 != subtotal+VAT 10500"],
        raw_ocr_text: "Invoice #INV-990 TRN 100234567890003",
        created_at: "2026-12-01T10:00:00Z",
      },
      {
        id: "doc-2",
        doc_number: "DOC-0009",
        doc_type: "mulkiya",
        title: "Patrol Mulkiya DXB-A-48210",
        file_name: "mulkiya.pdf",
        branch_code: "AUH-01",
        uploaded_by: "tariq.almaktoum@alnoor.ae",
        status: "verified",
        confidence_score: 0.96,
        extracted_fields: { plate: "DXB-A-48210" },
        missing_fields: [],
        mismatches: [],
        raw_ocr_text: "Mulkiya DXB-A-48210",
        created_at: "2026-11-30T10:00:00Z",
      },
    ];

    const mockSamples = [
      {
        filename: "01_invoice_al_futtaim_auto.pdf",
        doc_type: "vendor_invoice",
        title: "Al Futtaim Auto Parts Tax Invoice",
        description: "Valid UAE VAT invoice",
        ocr_text_hint: "TRN 100234567890003",
      },
    ];

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((input: string) => {
        if (input.includes("/documents/samples")) {
          return Promise.resolve(new Response(JSON.stringify(mockSamples), { status: 200 }));
        }
        return Promise.resolve(new Response(JSON.stringify(mockDocs), { status: 200 }));
      }),
    );

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <MemoryRouter>
            <DocumentsPage />
          </MemoryRouter>
        </ToastProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText("Al Futtaim Parts Invoice")).toBeInTheDocument();
      expect(screen.getByText("Patrol Mulkiya DXB-A-48210")).toBeInTheDocument();
    });

    // Search filters rows cleanly
    fireEvent.change(screen.getByLabelText("Search documents"), { target: { value: "Futtaim" } });
    expect(screen.getByText("Al Futtaim Parts Invoice")).toBeInTheDocument();
    expect(screen.queryByText("Patrol Mulkiya DXB-A-48210")).not.toBeInTheDocument();

    // Opening extracted fields drawer displays TRN & mismatches
    fireEvent.click(screen.getByRole("button", { name: /view fields/i }));
    await waitFor(() => {
      expect(screen.getByText("100234567890003")).toBeInTheDocument();
      expect(screen.getByText("Detected Validation Mismatches")).toBeInTheDocument();
    });
  });
});
