import { useState } from "react";
import {
  Car,
  Check,
  Copy,
  FileCheck2,
  Package,
  Sparkles,
  Users,
  Wallet,
} from "lucide-react";
import { useLanguage } from "../../app/LanguageContext";
import { StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/ToastContext";

export interface AgentRunItem {
  id: string;
  agent_name: string;
  prompt: string;
  response_text: string;
  tools_invoked?: string[];
  citations?: Array<{ source_id: string; title: string; similarity: number }>;
  confidence_score: number;
  status: string;
  duration_ms: number;
  created_at?: string;
}

export const AGENT_PROMPT_PRESETS: Record<string, string[]> = {
  executive_intelligence: [
    "Summarize overdue invoices, fleet utilization, and UAE VAT compliance risks.",
    "Give me a cross-branch brief on expiring Mulkiya, churn risks, and open AR.",
  ],
  fleet_maintenance: [
    "Identify vehicles needing preventative maintenance and expiring Mulkiya in 30 days.",
    "Report current fleet availability and overdue rental return exposures.",
  ],
  finance_accounting: [
    "Review overdue tax invoices, open AR balance, and 5% UAE VAT payable.",
    "Highlight unreconciled customer receipts and prepare overdue escalation summary.",
  ],
  crm_growth: [
    "List highest LTV corporate accounts and customers with elevated churn risk.",
    "Summarize active UAE B2B fleet leasing opportunities in pipeline.",
  ],
  procurement_supply: [
    "Audit suppliers with low SLA scores and list POs awaiting approval.",
    "Check spare parts reorder risks across our UAE service workshops.",
  ],
  document_intelligence: [
    "List flagged OCR documents with missing TRN or mismatched VAT totals.",
    "Summarize compliance documents awaiting human verification.",
  ],
  rental_operations: [
    "Scan due-today and overdue UAE rental contracts and draft EN/AR reminders.",
    "Summarize estimated late fees and overdue agreements awaiting coordinator escalation.",
  ],
};

export const DEFAULT_AGENT_PROMPTS = [
  "Summarize operational priorities, risks, and pending approvals in this scope.",
  "Provide a structured UAE compliance and KPI readiness briefing.",
];

interface ParsedSection {
  key: string;
  title: string;
  body: string;
  numbers: string[];
  accent: string;
  Icon: typeof Car;
}

function classifySection(rawLine: string): ParsedSection {
  const clean = rawLine.replace(/^[•\-*]\s*/, "").trim();
  const colonIdx = clean.indexOf(":");
  const title = colonIdx > 0 && colonIdx < 40 ? clean.slice(0, colonIdx).trim() : "Analysis";
  const body = colonIdx > 0 && colonIdx < 40 ? clean.slice(colonIdx + 1).trim() : clean;
  const numbers = clean.match(/(?:AED\s[\d,.]+|\d+(?:\.\d+)?%|\b\d+\s+(?:units|invoices|customers|suppliers|documents|overdue|active)\b)/gi) ?? [];

  const lower = title.toLowerCase();
  if (lower.includes("fleet") || lower.includes("rental")) {
    return { key: title, title, body, numbers, accent: "border-emerald-500/30 bg-emerald-500/5 text-emerald-300", Icon: Car };
  }
  if (lower.includes("finance") || lower.includes("vat")) {
    return { key: title, title, body, numbers, accent: "border-amber-500/30 bg-amber-500/5 text-amber-300", Icon: Wallet };
  }
  if (lower.includes("crm") || lower.includes("customer")) {
    return { key: title, title, body, numbers, accent: "border-sky-500/30 bg-sky-500/5 text-sky-300", Icon: Users };
  }
  if (lower.includes("procurement") || lower.includes("supplier")) {
    return { key: title, title, body, numbers, accent: "border-purple-500/30 bg-purple-500/5 text-purple-300", Icon: Package };
  }
  if (lower.includes("document") || lower.includes("ocr")) {
    return { key: title, title, body, numbers, accent: "border-rose-500/30 bg-rose-500/5 text-rose-300", Icon: FileCheck2 };
  }
  return { key: title, title, body, numbers, accent: "border-slate-700 bg-navy-950/70 text-slate-200", Icon: Sparkles };
}

export function AgentResponseCard({ run }: { run: AgentRunItem }) {
  const { showToast } = useToast();
  const { t } = useLanguage();
  const [copied, setCopied] = useState(false);

  const lines = run.response_text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

  const headerLines = lines.filter((l) => !l.startsWith("•") && !l.startsWith("- "));
  const sectionLines = lines.filter((l) => l.startsWith("•") || l.startsWith("- "));
  const parsedSections = sectionLines.map(classifySection);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(run.response_text);
      setCopied(true);
      showToast({ variant: "info", title: "Agent briefing copied to clipboard" });
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      showToast({ variant: "error", title: "Clipboard copy unavailable" });
    }
  };

  return (
    <article className="rounded-xl border border-slate-800 bg-navy-900/95 p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-800 pb-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-gold-400">{run.agent_name}</span>
            <StatusBadge status={run.status} />
            <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
              <bdi dir="ltr">Conf {run.confidence_score}% • {run.duration_ms} ms</bdi>
            </span>
          </div>
          <p className="mt-1 text-xs text-slate-300">&ldquo;{run.prompt}&rdquo;</p>
        </div>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-1.5 text-[11px] text-slate-200 hover:bg-slate-800"
        >
          {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? t("ai.copied") : t("ai.copyResult")}
        </button>
      </div>

      {headerLines.length > 0 && (
        <div className="rounded-lg border border-slate-800 bg-navy-950/60 px-3.5 py-2.5 text-xs text-slate-300 space-y-1">
          {headerLines.map((line, i) => (
            <p key={i}>{line}</p>
          ))}
        </div>
      )}

      {parsedSections.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {parsedSections.map((sec, i) => {
            const Icon = sec.Icon;
            return (
              <div key={`${sec.key}-${i}`} className={`rounded-xl border p-3.5 space-y-2 ${sec.accent}`}>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{sec.title}</span>
                  </div>
                </div>
                {sec.numbers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {sec.numbers.slice(0, 4).map((num, idx) => (
                      <span
                        key={idx}
                        className="rounded border border-white/10 bg-navy-950/80 px-2 py-0.5 font-mono text-[10px] font-semibold text-white"
                      >
                        <bdi dir="ltr">{num}</bdi>
                      </span>
                    ))}
                  </div>
                )}
                <p className="text-xs text-slate-200 leading-relaxed">{sec.body}</p>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="rounded-lg border border-slate-800 bg-navy-950 p-3.5 text-xs text-slate-200 whitespace-pre-wrap leading-relaxed">
          {run.response_text}
        </div>
      )}

      {run.citations && run.citations.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 pt-1 text-[10px] text-slate-400">
          <span className="uppercase tracking-wider font-mono text-slate-500">{t("ai.ragSources")}</span>
          {run.citations.slice(0, 4).map((c) => (
            <span
              key={c.source_id}
              className="rounded-full border border-slate-700 bg-navy-950 px-2 py-0.5 text-slate-300"
            >
              {c.title} ({Math.round(c.similarity * 100)}%)
            </span>
          ))}
        </div>
      )}
    </article>
  );
}
