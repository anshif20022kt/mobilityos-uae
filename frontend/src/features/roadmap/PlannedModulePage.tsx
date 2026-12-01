import { useParams } from "react-router-dom";
import { Layers, ShieldCheck } from "lucide-react";

const MODULE_BLUEPRINTS: Record<
  string,
  { title: string; release: string; systemOfRecord: string; summary: string; capabilities: string[] }
> = {
  crm: {
    title: "CRM & Customer Intelligence",
    release: "Release 2",
    systemOfRecord: "PostgreSQL (Pipeline) + Odoo Community (Partner Ledger)",
    summary:
      "Corporate UAE client onboarding with Trade Licence validation, fleet tender opportunity pipelines, and automated follow-up scoring.",
    capabilities: [
      "Corporate & VIP individual customer directory",
      "B2B fleet leasing opportunity pipeline",
      "Odoo res.partner synchronization boundary",
    ],
  },
  fleet: {
    title: "Fleet & Asset Management",
    release: "Release 2",
    systemOfRecord: "PostgreSQL (Operational Fleet) + Odoo Fixed Assets",
    summary:
      "Emirate-allocated vehicle inventory tracking VIN/chassis, Mulkiya expiry, Salik tags, odometer telemetry, and utilization analytics.",
    capabilities: [
      "Multi-branch vehicle transfer & availability matrix",
      "UAE Mulkiya & insurance renewal tracking",
      "Utilization & idle-asset diagnostics",
    ],
  },
  rentals: {
    title: "Rental & Contract Management",
    release: "Release 2",
    systemOfRecord: "PostgreSQL (Contracts) + Odoo Invoicing",
    summary:
      "Daily/monthly car rentals and long-term corporate leasing agreements with AED pricing, 5% UAE VAT calculation, and security deposits.",
    capabilities: [
      "Daily, monthly, and multi-year corporate lease contracts",
      "Branch check-out / check-in inspection workflow",
      "Automated AED + 5% VAT billing triggers",
    ],
  },
  finance: {
    title: "Finance, Accounting & UAE E-Invoicing",
    release: "Release 2 & Release 5",
    systemOfRecord: "Odoo Community ERP (Authoritative GL/AR/AP)",
    summary:
      "Odoo Community acts as the single accounting system of record for General Ledger, AR/AP, VAT returns, and payment reconciliation without ledger duplication.",
    capabilities: [
      "Zero ledger duplication: App DB stores Odoo IDs & read projections",
      "FTA 5% UAE VAT compliance & TRN validation",
      "Sandbox UAE e-invoicing preparation & schema validation (Release 5)",
    ],
  },
  maintenance: {
    title: "Maintenance & Workshop Management",
    release: "Release 3",
    systemOfRecord: "PostgreSQL + Odoo Inventory/Accounting",
    summary:
      "Job cards across Sharjah and Abu Dhabi service bays, preventive mileage schedules, and predictive breakdown alerts.",
    capabilities: [
      "Workshop bay scheduling & technician work orders",
      "Spare parts consumption linked to procurement",
      "Predictive maintenance ML signals (Release 4)",
    ],
  },
  procurement: {
    title: "Procurement & Supplier Management",
    release: "Release 3",
    systemOfRecord: "PostgreSQL (Approvals) + Odoo Purchase/Vendor Bills",
    summary:
      "UAE parts suppliers, OEM dealerships, multi-tier purchase order approvals, and goods receipt verification.",
    capabilities: [
      "Role-hierarchy PO approval thresholds",
      "Vendor SLA & trade licence tracking",
      "Three-way PO / GRN / invoice matching",
    ],
  },
  documents: {
    title: "Intelligent Document Processing (OCR)",
    release: "Release 4",
    systemOfRecord: "Object Storage + MongoDB (Raw OCR) + pgvector",
    summary:
      "OCR extraction for Emirates IDs, Trade Licences, Mulkiya cards, and vendor invoices with mismatch flagging.",
    capabilities: [
      "Raw OCR extraction trees persisted in MongoDB",
      "Invoice vs. PO line mismatch detection",
      "Semantic document search via pgvector",
    ],
  },
  automation: {
    title: "Workflow Automation Centre (n8n)",
    release: "Release 3",
    systemOfRecord: "n8n Orchestrator + FastAPI Signed Webhooks",
    summary:
      "Event-driven workflows for overdue invoice reminders, Mulkiya expiry alerts, and multi-stage approval routing.",
    capabilities: [
      "HMAC-signed webhook integration with FastAPI",
      "Human-in-the-loop approval escalation",
      "Automated email/Slack/WhatsApp enterprise notifications",
    ],
  },
  ai_agents: {
    title: "AI Business Intelligence & Operations Agents",
    release: "Release 4",
    systemOfRecord: "LangChain / LangGraph + Tenant-Scoped FastAPI Tools",
    summary:
      "Six specialized enterprise AI agents (Fleet, Finance, Maintenance, CRM, Document, Management) operating strictly through permission-checked APIs.",
    capabilities: [
      "No raw DB access: agents call RBAC-enforced FastAPI tools",
      "Mandatory human approval for financial or stateful actions",
      "Natural-language executive BI with pgvector RAG",
    ],
  },
};

export function PlannedModulePage() {
  const { moduleId } = useParams();
  const spec = (moduleId && MODULE_BLUEPRINTS[moduleId]) || {
    title: "Enterprise Module",
    release: "Upcoming Release",
    systemOfRecord: "MOBILITYOS UAE Core",
    summary: "Scheduled for upcoming milestone implementation.",
    capabilities: [],
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div className="rounded-2xl border border-slate-800 bg-navy-900/90 p-6">
        <div className="inline-flex items-center gap-2 rounded-full border border-sky-500/30 bg-sky-500/10 px-3 py-1 text-[11px] font-mono text-sky-300">
          <Layers className="h-3.5 w-3.5" />
          Scheduled for {spec.release}
        </div>
        <h1 className="mt-4 text-2xl font-bold text-white">{spec.title}</h1>
        <p className="mt-2 text-sm text-slate-300 leading-relaxed">{spec.summary}</p>

        <div className="mt-5 rounded-xl border border-slate-800 bg-navy-950/70 p-4">
          <div className="text-[11px] uppercase tracking-wider text-slate-400">
            System of Record & Integration Boundary
          </div>
          <div className="mt-1 text-xs font-mono text-gold-400">{spec.systemOfRecord}</div>
        </div>

        {spec.capabilities.length > 0 && (
          <div className="mt-5 space-y-2">
            <div className="text-xs font-semibold text-slate-200">Planned Architectural Capabilities</div>
            {spec.capabilities.map((cap) => (
              <div
                key={cap}
                className="flex items-center gap-2.5 rounded-lg border border-slate-800/80 bg-navy-950/50 px-3.5 py-2.5 text-xs text-slate-300"
              >
                <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                {cap}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
