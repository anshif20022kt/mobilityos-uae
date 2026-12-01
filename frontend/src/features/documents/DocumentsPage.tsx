import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, FileCheck2, Upload } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { apiRequest } from "../../lib/api";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") || "http://localhost:8000/api/v1";

interface DocItem {
  id: string;
  doc_number: string;
  doc_type: string;
  title: string;
  file_name: string;
  version: number;
  status: string;
  ocr_language: string;
  confidence_score: number;
  extracted_fields: Record<string, unknown>;
  missing_fields: string[];
  mismatches: string[];
  expiry_date: string | null;
}

export function DocumentsPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const qc = useQueryClient();
  const tenant = { accessToken, companyId, branchId };
  const [docType, setDocType] = useState("vendor_invoice");
  const [title, setTitle] = useState("");
  const [hint, setHint] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  const { data: docs = [] } = useQuery({
    queryKey: ["documents-list", companyId, branchId],
    queryFn: () => apiRequest<DocItem[]>("/documents", { tenant }),
    enabled: Boolean(accessToken && companyId),
  });

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file || !accessToken || !companyId) return;
    setUploadStatus("Extracting OCR fields...");
    const formData = new FormData();
    formData.append("doc_type", docType);
    formData.append("title", title || file.name);
    if (hint.trim()) formData.append("ocr_text_hint", hint.trim());
    formData.append("file", file);

    const headers = new Headers();
    headers.set("Authorization", `Bearer ${accessToken}`);
    headers.set("X-Company-Id", companyId);
    if (branchId) headers.set("X-Branch-Id", branchId);

    const res = await fetch(`${API_BASE_URL}/documents/upload`, {
      method: "POST",
      headers,
      body: formData,
    });
    if (res.ok) {
      const body = await res.json();
      setUploadStatus(`Extracted ${body.doc_number} (v${body.version}, confidence ${body.confidence_score}%)`);
      setTitle("");
      setHint("");
      setFile(null);
      await qc.invalidateQueries({ queryKey: ["documents-list"] });
    } else {
      setUploadStatus("Upload failed");
    }
  };

  const verifyDoc = useMutation({
    mutationFn: (id: string) => apiRequest(`/documents/${id}/verify`, { method: "POST", tenant }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["documents-list"] });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-bold text-white">Intelligent Document Processing (OCR)</h1>
        <p className="text-xs text-slate-400">
          Arabic/English OCR extraction, UAE Trade Licence/Emirates ID validation, PO mismatch flagging & RAG indexing.
        </p>
      </div>

      {hasPermission("documents:write") && (
        <form onSubmit={handleUpload} className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-white">
            <Upload className="h-4 w-4 text-gold-400" /> Upload & Extract Document
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
            <select value={docType} onChange={(e) => setDocType(e.target.value)} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white">
              <option value="vendor_invoice">Vendor Invoice</option>
              <option value="trade_licence">UAE Trade Licence</option>
              <option value="emirates_id">Emirates ID</option>
              <option value="mulkiya">Vehicle Mulkiya</option>
              <option value="insurance">Vehicle Insurance</option>
              <option value="rental_agreement">Rental Agreement</option>
              <option value="purchase_order">Purchase Order</option>
              <option value="employment_doc">Employment Document</option>
            </select>
            <input required placeholder="Document Title" value={title} onChange={(e) => setTitle(e.target.value)} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-white" />
            <input required type="file" accept=".pdf,.png,.jpg,.jpeg,.txt" onChange={(e) => setFile(e.target.files?.[0] || null)} className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-1.5 text-slate-300" />
          </div>
          <input
            placeholder="Optional OCR text / Arabic-English snippet (e.g. PO-2026-0412 TOTAL AED 25200.00 TRN 100311220400003)"
            value={hint}
            onChange={(e) => setHint(e.target.value)}
            className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white"
          />
          <div className="flex items-center justify-between">
            <button type="submit" className="rounded-lg bg-gold-500 hover:bg-gold-400 px-4 py-2 text-xs font-semibold text-navy-950">
              Run OCR Extraction & Mismatch Check
            </button>
            {uploadStatus && <span className="font-mono text-xs text-emerald-300">{uploadStatus}</span>}
          </div>
        </form>
      )}

      <div className="space-y-3">
        {docs.map((d) => (
          <div key={d.id} className="rounded-xl border border-slate-800 bg-navy-900/90 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-sky-400" />
                <span className="font-mono text-xs text-gold-400 font-semibold">{d.doc_number} (v{d.version})</span>
                <span className="text-sm font-semibold text-white">{d.title}</span>
              </div>
              <div className="flex items-center gap-2 text-xs">
                <span className="font-mono text-slate-400">Lang: {d.ocr_language} • Conf: {d.confidence_score}%</span>
                <span className={`rounded px-2 py-0.5 text-[10px] font-mono uppercase ${
                  d.status === "verified" ? "bg-emerald-500/20 text-emerald-300" :
                  d.status === "mismatch_flagged" ? "bg-rose-500/20 text-rose-300" : "bg-amber-500/20 text-amber-300"
                }`}>{d.status}</span>
                {d.status !== "verified" && hasPermission("documents:verify") && (
                  <button onClick={() => verifyDoc.mutate(d.id)} className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2.5 py-1 text-[10px] text-emerald-300">
                    <CheckCircle2 className="h-3 w-3" /> Human Verify
                  </button>
                )}
              </div>
            </div>

            <div className="rounded-lg bg-navy-950/70 border border-slate-800 p-3 font-mono text-[11px] text-sky-300">
              Extracted Fields: {JSON.stringify(d.extracted_fields)}
            </div>

            {d.mismatches.length > 0 && (
              <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 p-2.5 text-xs text-rose-300 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>{d.mismatches.join(" | ")}</span>
              </div>
            )}
            {d.missing_fields.length > 0 && (
              <div className="text-[11px] text-amber-300 font-mono">
                Missing expected fields: {d.missing_fields.join(", ")}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
