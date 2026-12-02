import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  CheckCircle2,
  Eye,
  FileText,
  FileUp,
  Loader2,
  Search,
  Sparkles,
  Upload,
  X,
} from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import {
  EmptyStateCard,
  ExportCsvButton,
  RefreshStatusBar,
  TableSkeleton,
  usePageAutoRefresh,
} from "../../components/DataTableUtils";
import { DataQualityBadge, StatusBadge } from "../../components/StatusBadge";
import { useToast } from "../../components/ToastContext";
import { API_BASE_URL, apiRequest } from "../../lib/api";
import { detectLowQualityText, downloadCsv, formatDateTime } from "../../lib/validation";

export interface DocItem {
  id: string;
  doc_number: string;
  doc_type: string;
  title: string;
  file_name: string;
  mime_type?: string | null;
  file_size_bytes?: number | null;
  branch_id?: string | null;
  branch_code?: string | null;
  branch_name?: string | null;
  uploaded_by?: string | null;
  ocr_language?: string | null;
  version?: number;
  status: string;
  confidence_score: number;
  extracted_fields: Record<string, string | number | boolean | null>;
  missing_fields?: string[];
  mismatches?: string[];
  raw_ocr_text?: string | null;
  expiry_date?: string | null;
  created_at?: string | null;
}

interface UaeSampleItem {
  filename: string;
  doc_type: string;
  title: string;
  description: string;
  ocr_text_hint: string;
}

const ALLOWED_EXTENSIONS = [".pdf", ".png", ".jpg", ".jpeg", ".txt"];
const MAX_FILE_BYTES = 10 * 1024 * 1024;

export function DocumentsPage() {
  const { accessToken, companyId, branchId, hasPermission } = useAuth();
  const { t, isRtl } = useLanguage();
  const qc = useQueryClient();
  const { showToast } = useToast();
  const tenant = { accessToken, companyId, branchId };
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [docType, setDocType] = useState("vendor_invoice");
  const [title, setTitle] = useState("");
  const [hint, setHint] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const [selectedSampleFile, setSelectedSampleFile] = useState("");
  const [loadingSample, setLoadingSample] = useState(false);

  const [searchQuery, setSearchQuery] = useState("");
  const [filterType, setFilterType] = useState("all");
  const [filterStatus, setFilterStatus] = useState("all");
  const [filterBranch, setFilterBranch] = useState("all");

  const [highlightedDocId, setHighlightedDocId] = useState<string | null>(null);
  const [drawerDoc, setDrawerDoc] = useState<DocItem | null>(null);

  const { data: docs = [], isLoading, refetch } = useQuery({
    queryKey: ["documents-list", companyId, branchId],
    queryFn: () => apiRequest<DocItem[]>("/documents", { tenant }),
    enabled: Boolean(accessToken && companyId),
  });

  const { data: samples = [] } = useQuery({
    queryKey: ["uae-document-samples", companyId],
    queryFn: () => apiRequest<UaeSampleItem[]>("/documents/samples", { tenant }),
    enabled: Boolean(accessToken && companyId),
    staleTime: 10 * 60 * 1000,
  });

  const { lastUpdated, isRefreshing, triggerRefresh } = usePageAutoRefresh(() => refetch(), 45000);

  useEffect(() => {
    if (!highlightedDocId) return;
    const timer = window.setTimeout(() => setHighlightedDocId(null), 5000);
    return () => window.clearTimeout(timer);
  }, [highlightedDocId]);

  useEffect(() => {
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && drawerDoc) {
        setDrawerDoc(null);
      }
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [drawerDoc]);

  const validateAndAttachFile = (candidate: File | null) => {
    setUploadError(null);
    if (!candidate) {
      setFile(null);
      return;
    }
    const lowerName = candidate.name.toLowerCase();
    const validExt = ALLOWED_EXTENSIONS.some((ext) => lowerName.endsWith(ext));
    if (!validExt) {
      const msg = `Unsupported file "${candidate.name}". Allowed formats: ${ALLOWED_EXTENSIONS.join(", ")}.`;
      setUploadError(msg);
      showToast({ variant: "error", title: "Invalid file type", message: msg });
      return;
    }
    if (candidate.size > MAX_FILE_BYTES) {
      const msg = `File "${candidate.name}" exceeds the 10 MB limit.`;
      setUploadError(msg);
      showToast({ variant: "error", title: "File too large", message: msg });
      return;
    }
    setFile(candidate);
    if (!title.trim()) {
      setTitle(candidate.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " "));
    }
  };

  const handleLoadSample = async (filenameOverride?: string) => {
    const chosenName = filenameOverride || selectedSampleFile || samples[0]?.filename;
    if (!chosenName || !accessToken || !companyId) return;
    const meta = samples.find((s) => s.filename === chosenName);
    setLoadingSample(true);
    setUploadError(null);
    try {
      const headers = new Headers();
      headers.set("Authorization", `Bearer ${accessToken}`);
      headers.set("X-Company-Id", companyId);
      if (branchId) headers.set("X-Branch-Id", branchId);
      const res = await fetch(`${API_BASE_URL}/documents/samples/${encodeURIComponent(chosenName)}`, {
        headers,
      });
      if (!res.ok) {
        throw new Error(`Unable to fetch sample (${res.status})`);
      }
      const blob = await res.blob();
      const mimeType = chosenName.endsWith(".pdf") ? "application/pdf" : "text/plain";
      const sampleFile = new File([blob], chosenName, { type: mimeType });
      setFile(sampleFile);
      if (meta) {
        setDocType(meta.doc_type);
        setTitle(meta.title);
        setHint(meta.ocr_text_hint);
      }
      showToast({
        variant: "info",
        title: "UAE sample document loaded",
        message: `${meta?.title ?? chosenName} ready for OCR upload.`,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to load UAE sample document.";
      setUploadError(message);
      showToast({ variant: "error", title: "Sample load failed", message });
    } finally {
      setLoadingSample(false);
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setUploadError("Please select or drop a document file, or load a UAE sample first.");
      return;
    }
    if (!accessToken || !companyId) return;

    setUploadError(null);
    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("doc_type", docType);
      formData.append("title", title.trim() || file.name);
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
      if (!res.ok) {
        let errMessage = `Upload failed (${res.status})`;
        try {
          const body = (await res.json()) as { detail?: string; error?: { message?: string } };
          errMessage = body.error?.message ?? body.detail ?? errMessage;
        } catch {
          // ignore non-json error
        }
        throw new Error(errMessage);
      }

      const uploaded = (await res.json()) as DocItem;
      qc.setQueryData<DocItem[]>(["documents-list", companyId, branchId], (prev = []) => [
        uploaded,
        ...prev.filter((d) => d.id !== uploaded.id),
      ]);
      void qc.invalidateQueries({ queryKey: ["documents-list"] });

      setTitle("");
      setHint("");
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setHighlightedDocId(uploaded.id);
      setDrawerDoc(uploaded);

      showToast({
        variant: uploaded.status === "flagged" ? "warning" : "success",
        title: `${uploaded.doc_number} extracted (${Math.round(uploaded.confidence_score * 100)}% confidence)`,
        message:
          uploaded.mismatches && uploaded.mismatches.length > 0
            ? `Flagged: ${uploaded.mismatches[0]}`
            : "Extracted fields opened in the inspection panel.",
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Upload failed.";
      setUploadError(message);
      showToast({ variant: "error", title: "OCR upload failed", message });
    } finally {
      setIsUploading(false);
    }
  };

  const verifyDoc = useMutation({
    mutationFn: (id: string) => apiRequest<DocItem>(`/documents/${id}/verify`, { method: "POST", tenant }),
    onSuccess: (updated, id) => {
      qc.setQueryData<DocItem[]>(["documents-list", companyId, branchId], (prev = []) =>
        prev.map((d) => (d.id === id ? { ...d, status: updated.status ?? "verified" } : d)),
      );
      setDrawerDoc((prev) => (prev && prev.id === id ? { ...prev, status: updated.status ?? "verified" } : prev));
      void qc.invalidateQueries({ queryKey: ["documents-list"] });
      showToast({ variant: "success", title: "Document verified", message: `${updated.doc_number} marked verified.` });
    },
    onError: (err) => {
      showToast({
        variant: "error",
        title: "Verification failed",
        message: err instanceof Error ? err.message : "Unable to verify document.",
      });
    },
  });

  const branchOptions = useMemo(() => {
    const map = new Map<string, string>();
    docs.forEach((d) => {
      if (d.branch_code) map.set(d.branch_code, d.branch_name ?? d.branch_code);
    });
    return Array.from(map.entries());
  }, [docs]);

  const filteredDocs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return docs.filter((d) => {
      if (filterType !== "all" && d.doc_type !== filterType) return false;
      if (filterStatus !== "all" && d.status !== filterStatus) return false;
      if (filterBranch !== "all" && (d.branch_code ?? "HQ") !== filterBranch) return false;
      if (!q) return true;
      return (
        d.title.toLowerCase().includes(q) ||
        d.doc_number.toLowerCase().includes(q) ||
        d.file_name.toLowerCase().includes(q) ||
        (d.uploaded_by ?? "").toLowerCase().includes(q) ||
        (d.branch_code ?? "").toLowerCase().includes(q)
      );
    });
  }, [docs, searchQuery, filterType, filterStatus, filterBranch]);

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-white flex items-center gap-2">
            <FileText className="h-5 w-5 text-emerald-400" /> {t("docs.title")}
          </h1>
          <p className="text-xs text-slate-400">
            {t("docs.subtitle")}
          </p>
        </div>
        <RefreshStatusBar
          lastUpdated={lastUpdated}
          isRefreshing={isRefreshing}
          onRefresh={() => void triggerRefresh()}
        />
      </div>

      {hasPermission("documents:upload") && (
        <form onSubmit={handleUpload} className="rounded-xl border border-slate-800 bg-navy-900 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-white">{t("docs.uploadHeading")}</h2>
              <span className="text-[11px] text-slate-400">PDF, PNG, JPG, TXT • max 10 MB</span>
            </div>

            {samples.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Choose UAE sample document"
                  value={selectedSampleFile || samples[0]?.filename || ""}
                  onChange={(e) => setSelectedSampleFile(e.target.value)}
                  className="rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-1.5 text-xs text-slate-200 max-w-xs"
                >
                  {samples.map((s) => (
                    <option key={s.filename} value={s.filename}>
                      {s.title}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={loadingSample}
                  onClick={() => void handleLoadSample()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-300 hover:bg-amber-500/20 disabled:opacity-50"
                >
                  {loadingSample ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                  {t("docs.loadSample")}
                </button>
              </div>
            )}
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setDragActive(true);
            }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              const dropped = e.dataTransfer.files?.[0] ?? null;
              validateAndAttachFile(dropped);
            }}
            className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
              dragActive
                ? "border-emerald-400 bg-emerald-500/10"
                : "border-slate-700 bg-navy-950/60 hover:border-slate-600"
            }`}
          >
            <input
              ref={fileInputRef}
              id="ocr-file-input"
              type="file"
              accept=".pdf,.png,.jpg,.jpeg,.txt"
              onChange={(e) => validateAndAttachFile(e.target.files?.[0] ?? null)}
              className="sr-only"
            />
            <label htmlFor="ocr-file-input" className="cursor-pointer flex flex-col items-center gap-1.5">
              <Upload className="h-5 w-5 text-emerald-400" />
              {file ? (
                <p className="text-xs text-emerald-300 font-medium">
                  Attached: {file.name} ({Math.max(1, Math.round(file.size / 1024))} KB)
                </p>
              ) : (
                <p className="text-xs text-slate-300">
                  Drag & drop a PDF/image/text document here, or <span className="text-emerald-400 underline">browse files</span>
                </p>
              )}
            </label>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-center">
            <select
              aria-label="Document Type"
              value={docType}
              onChange={(e) => setDocType(e.target.value)}
              className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-slate-200"
            >
              <option value="vendor_invoice">Vendor Invoice</option>
              <option value="trade_licence">UAE Trade Licence</option>
              <option value="emirates_id">Emirates ID</option>
              <option value="mulkiya">Vehicle Mulkiya</option>
              <option value="insurance">Vehicle Insurance</option>
              <option value="rental_agreement">Rental Agreement</option>
              <option value="purchase_order">Purchase Order</option>
              <option value="rta_notice">RTA / Salik Notice</option>
              <option value="employment_doc">Employment Document</option>
            </select>
            <input
              aria-label="Document Title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Document Title (e.g. Al Futtaim Invoice)"
              className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white"
            />
            <input
              aria-label="OCR text hint"
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              placeholder="Optional OCR hint (TRN, plate, Emirates ID, expiry)"
              className="rounded-lg border border-slate-700 bg-navy-950 px-3 py-2 text-xs text-white"
            />
            <button
              type="submit"
              disabled={isUploading}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-navy-950 hover:bg-emerald-400 disabled:opacity-60"
            >
              {isUploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileUp className="h-3.5 w-3.5" />}
              {isUploading ? "Extracting OCR..." : t("docs.uploadBtn")}
            </button>
          </div>

          {uploadError && (
            <div role="alert" className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              {uploadError}
            </div>
          )}
        </form>
      )}

      <section aria-label="Documents Table" className="rounded-xl border border-slate-800 bg-navy-900 p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-white">
              {t("docs.tableHeading")} ({filteredDocs.length}
              {filteredDocs.length !== docs.length ? ` of ${docs.length}` : ""})
            </h2>
            <p className="text-[11px] text-slate-400">Sorted newest first • Click &ldquo;View Fields&rdquo; to inspect extracted OCR data</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-500 absolute left-2.5 top-2.5" />
              <input
                aria-label="Search documents"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search title, doc #, user..."
                className="rounded-lg border border-slate-700 bg-navy-950 pl-8 pr-3 py-1.5 text-xs text-white placeholder-slate-500"
              />
            </div>
            <select
              aria-label="Filter by document type"
              value={filterType}
              onChange={(e) => setFilterType(e.target.value)}
              className="rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="all">All Types</option>
              <option value="vendor_invoice">Vendor Invoice</option>
              <option value="trade_licence">UAE Trade Licence</option>
              <option value="emirates_id">Emirates ID</option>
              <option value="mulkiya">Vehicle Mulkiya</option>
              <option value="insurance">Vehicle Insurance</option>
              <option value="rental_agreement">Rental Agreement</option>
              <option value="purchase_order">Purchase Order</option>
              <option value="rta_notice">RTA / Salik Notice</option>
              <option value="employment_doc">Employment Document</option>
            </select>
            <select
              aria-label="Filter by status"
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="all">All Statuses</option>
              <option value="uploaded">Uploaded</option>
              <option value="verified">Verified</option>
              <option value="flagged">Flagged</option>
            </select>
            <select
              aria-label="Filter by branch"
              value={filterBranch}
              onChange={(e) => setFilterBranch(e.target.value)}
              className="rounded-lg border border-slate-700 bg-navy-950 px-2.5 py-1.5 text-xs text-slate-200"
            >
              <option value="all">All Branches</option>
              {branchOptions.map(([code, name]) => (
                <option key={code} value={code}>
                  {code} — {name}
                </option>
              ))}
            </select>
            <ExportCsvButton
              disabled={filteredDocs.length === 0}
              onClick={() =>
                downloadCsv(
                  "mobilityos-documents.csv",
                  ["Doc Number", "Title", "Type", "Status", "Branch", "Confidence", "Uploaded By", "Uploaded At"],
                  filteredDocs.map((d) => [
                    d.doc_number,
                    d.title,
                    d.doc_type,
                    d.status,
                    d.branch_code ?? "HQ",
                    `${Math.round(d.confidence_score * 100)}%`,
                    d.uploaded_by ?? "",
                    d.created_at ?? "",
                  ]),
                )
              }
            />
          </div>
        </div>

        {isLoading ? (
          <TableSkeleton rows={5} cols={7} />
        ) : filteredDocs.length === 0 ? (
          <EmptyStateCard
            title={docs.length === 0 ? "No documents uploaded in this branch yet" : "No documents match these filters"}
            description={
              docs.length === 0
                ? "Upload an invoice, Mulkiya, Emirates ID, or Trade Licence above to run OCR extraction."
                : "Try clearing search text or changing the status/type filter."
            }
            guide={[
              "Use 'Load UAE sample document' to test real EN/AR UAE documents immediately.",
              "OCR highlights missing TRNs, 5% VAT totals, and expired document dates automatically.",
            ]}
            actionLabel={docs.length === 0 && samples.length > 0 ? "Load UAE sample document" : "Clear filters"}
            onAction={() => {
              if (docs.length === 0 && samples.length > 0) {
                void handleLoadSample(samples[0].filename);
              } else {
                setSearchQuery("");
                setFilterType("all");
                setFilterStatus("all");
                setFilterBranch("all");
              }
            }}
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-start text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-slate-400">
                  <th className="pb-2.5 pe-3 font-medium">{t("docs.col.title")}</th>
                  <th className="pb-2.5 pe-3 font-medium">{t("docs.col.type")}</th>
                  <th className="pb-2.5 pe-3 font-medium">{t("docs.col.status")}</th>
                  <th className="pb-2.5 pe-3 font-medium">{t("docs.col.branch")}</th>
                  <th className="pb-2.5 pe-3 font-medium">{t("docs.col.confidence")}</th>
                  <th className="pb-2.5 pe-3 font-medium">{t("docs.col.uploadedBy")}</th>
                  <th className="pb-2.5 pe-3 font-medium">{t("docs.col.uploadedAt")}</th>
                  <th className="pb-2.5 font-medium text-end">{t("docs.col.actions")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {filteredDocs.map((doc) => {
                  const isHighlighted = doc.id === highlightedDocId;
                  const titleQuality = detectLowQualityText(doc.title, "Document title");
                  const confidencePct = Math.round(doc.confidence_score * 100);
                  return (
                    <tr
                      key={doc.id}
                      className={`transition-colors ${
                        isHighlighted
                          ? "bg-emerald-500/15 ring-1 ring-inset ring-emerald-400"
                          : "hover:bg-navy-950/60"
                      }`}
                    >
                      <td className="py-3 pr-3 align-top">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-semibold text-white">{doc.title}</span>
                          {isHighlighted && (
                            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                              NEW
                            </span>
                          )}
                          <DataQualityBadge reason={titleQuality} />
                        </div>
                        <div className="font-mono text-[11px] text-slate-400">
                          {doc.doc_number} • {doc.file_name}
                        </div>
                        {doc.mismatches && doc.mismatches.length > 0 && (
                          <div className="text-[11px] text-rose-300 mt-0.5">{doc.mismatches[0]}</div>
                        )}
                      </td>
                      <td className="py-3 pr-3 align-top text-slate-300 capitalize">
                        {doc.doc_type.replace(/_/g, " ")}
                      </td>
                      <td className="py-3 pr-3 align-top">
                        <StatusBadge status={doc.status} />
                      </td>
                      <td className="py-3 pr-3 align-top font-mono text-slate-300">
                        {doc.branch_code ?? "HQ"}
                      </td>
                      <td className="py-3 pr-3 align-top">
                        <div className="flex items-center gap-2">
                          <div className="h-1.5 w-16 rounded-full bg-slate-800 overflow-hidden">
                            <div
                              className={`h-full ${
                                confidencePct >= 85
                                  ? "bg-emerald-400"
                                  : confidencePct >= 65
                                    ? "bg-amber-400"
                                    : "bg-rose-400"
                              }`}
                              style={{ width: `${Math.min(100, Math.max(0, confidencePct))}%` }}
                            />
                          </div>
                          <span className="font-mono text-slate-200">{confidencePct}%</span>
                        </div>
                      </td>
                      <td className="py-3 pr-3 align-top text-slate-300">{doc.uploaded_by ?? "System"}</td>
                      <td className="py-3 pr-3 align-top text-slate-400 whitespace-nowrap">
                        {formatDateTime(doc.created_at)}
                      </td>
                      <td className="py-3 align-top text-right whitespace-nowrap space-x-1.5">
                        <button
                          type="button"
                          onClick={() => setDrawerDoc(doc)}
                          className="inline-flex items-center gap-1 rounded border border-slate-700 bg-navy-950 px-2.5 py-1 text-[11px] text-slate-200 hover:bg-slate-800"
                        >
                          <Eye className="h-3 w-3" /> {t("docs.viewFields")}
                        </button>
                        {hasPermission("documents:verify") && doc.status !== "verified" && (
                          <button
                            type="button"
                            disabled={verifyDoc.isPending}
                            onClick={() => verifyDoc.mutate(doc.id)}
                            className="inline-flex items-center gap-1 rounded border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-50"
                          >
                            <CheckCircle2 className="h-3 w-3" /> {t("docs.verify")}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {drawerDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Extracted fields for ${drawerDoc.title}`}
          className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs"
          onClick={() => setDrawerDoc(null)}
        >
          <aside
            className="h-full w-full max-w-lg overflow-y-auto border-l border-slate-700 bg-navy-900 p-6 shadow-2xl space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-800 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-emerald-400">{drawerDoc.doc_number}</span>
                  <StatusBadge status={drawerDoc.status} />
                </div>
                <h3 className="mt-1 text-base font-bold text-white">{drawerDoc.title}</h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  {drawerDoc.file_name} • {drawerDoc.branch_code ?? "HQ"} • {Math.round(drawerDoc.confidence_score * 100)}% OCR confidence
                </p>
              </div>
              <button
                type="button"
                aria-label="Close extracted fields drawer"
                onClick={() => setDrawerDoc(null)}
                className="rounded-lg border border-slate-700 p-1.5 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {drawerDoc.mismatches && drawerDoc.mismatches.length > 0 && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3.5 text-xs text-rose-200 space-y-1">
                <p className="font-semibold text-rose-300">Detected Validation Mismatches</p>
                <ul className="list-disc list-inside space-y-0.5">
                  {drawerDoc.mismatches.map((m) => (
                    <li key={m}>{m}</li>
                  ))}
                </ul>
              </div>
            )}

            {drawerDoc.missing_fields && drawerDoc.missing_fields.length > 0 && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-200">
                <span className="font-semibold text-amber-300">Missing Expected Fields:</span>{" "}
                {drawerDoc.missing_fields.join(", ")}
              </div>
            )}

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                Extracted Fields
              </h4>
              {Object.keys(drawerDoc.extracted_fields ?? {}).length === 0 ? (
                <p className="text-xs text-slate-400 italic">No structured regex entities detected in uploaded content.</p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {Object.entries(drawerDoc.extracted_fields).map(([key, val]) => (
                    <div key={key} className="rounded-lg border border-slate-800 bg-navy-950 p-2.5">
                      <p className="text-[10px] font-mono uppercase text-slate-500">{key.replace(/_/g, " ")}</p>
                      <p className="mt-0.5 text-xs font-medium text-white break-all">{String(val)}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {drawerDoc.raw_ocr_text && (
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                  Raw OCR Text Excerpt
                </h4>
                <pre className="max-h-48 overflow-y-auto rounded-xl border border-slate-800 bg-navy-950 p-3 font-mono text-[11px] text-slate-300 whitespace-pre-wrap">
                  {drawerDoc.raw_ocr_text}
                </pre>
              </div>
            )}

            <div className="flex items-center justify-between border-t border-slate-800 pt-4 text-xs">
              <span className="text-slate-400">
                Uploaded by {drawerDoc.uploaded_by ?? "System"} • {formatDateTime(drawerDoc.created_at)}
              </span>
              {hasPermission("documents:verify") && drawerDoc.status !== "verified" && (
                <button
                  type="button"
                  disabled={verifyDoc.isPending}
                  onClick={() => verifyDoc.mutate(drawerDoc.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 font-semibold text-navy-950 hover:bg-emerald-400 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-3.5 w-3.5" /> Verify Document
                </button>
              )}
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
