const EMIRATES_ID_RE = /^784-\d{4}-\d{7}-\d$/;
const UAE_TRN_RE = /^\d{15}$/;
const UAE_PHONE_RE = /^(?:\+971|00971|0)(?:5[024568]\d{7}|[234679]\d{7})$/;
const UAE_PLATE_RE = /^(DXB|AUH|SHJ|AJM|UAQ|RAK|FUJ)-[A-Z0-9]{1,2}-\d{1,6}$/;

export function validateEmiratesId(raw: string): string | null {
  const val = raw.trim();
  if (!val) return null;
  if (!EMIRATES_ID_RE.test(val)) {
    return "Emirates ID must match UAE format 784-YYYY-NNNNNNN-C (e.g. 784-1990-1234567-1).";
  }
  return null;
}

export function validateUaeTrn(raw: string): string | null {
  const val = raw.trim();
  if (!val) return null;
  if (!UAE_TRN_RE.test(val)) {
    return "UAE FTA Tax Registration Number (TRN) must be exactly 15 digits (e.g. 100234567890003).";
  }
  return null;
}

export function validateUaePhone(raw: string): string | null {
  const cleaned = raw.trim().replace(/[\s\-()]/g, "");
  if (!cleaned) return null;
  if (!UAE_PHONE_RE.test(cleaned)) {
    return "Phone must be a valid UAE number starting with +971 or 05x/0x (e.g. +971501234567).";
  }
  return null;
}

export function validateUaePlate(raw: string): string | null {
  const normalized = raw.trim().toUpperCase();
  if (!normalized) return "Plate number is required.";
  if (!UAE_PLATE_RE.test(normalized)) {
    return "UAE plate must follow EMIRATE-CODE-NUMBER format (e.g. DXB-A-48210 or AUH-12-90411).";
  }
  return null;
}

const OBVIOUS_TEST_TOKENS = new Set([
  "111",
  "000",
  "123",
  "1234",
  "12345",
  "test",
  "testing",
  "demo",
  "asdf",
  "xxx",
  "n/a",
  "na",
  "tbd",
]);

export function detectLowQualityText(
  value: string | null | undefined,
  fieldLabel = "Field",
): string | null {
  const val = (value ?? "").trim();
  if (!val) return null;
  const lower = val.toLowerCase();
  if (OBVIOUS_TEST_TOKENS.has(lower) || /^(.)\1{2,}$/.test(lower) || val.length < 3) {
    return `${fieldLabel} looks like placeholder/test input ("${val}"). Review before regulatory submission.`;
  }
  return null;
}

export function formatAed(value: number | string | null | undefined): string {
  const num = Number(value ?? 0);
  if (Number.isNaN(num)) return "AED 0";
  return `AED ${num.toLocaleString("en-AE", { maximumFractionDigits: 2 })}`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toLocaleString("en-AE", {
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function escapeCsvCell(val: string | number | boolean | null | undefined): string {
  if (val === null || val === undefined) return "";
  const str = String(val);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function downloadCsv(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | boolean | null | undefined>>,
) {
  const lines = [headers.map(escapeCsvCell).join(","), ...rows.map((r) => r.map(escapeCsvCell).join(","))];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export async function downloadAuthorizedPdf(
  apiBaseUrl: string,
  path: string,
  filename: string,
  tenant: { accessToken: string | null; companyId: string | null; branchId?: string | null },
) {
  const headers = new Headers();
  if (tenant.accessToken) headers.set("Authorization", `Bearer ${tenant.accessToken}`);
  if (tenant.companyId) headers.set("X-Company-Id", tenant.companyId);
  if (tenant.branchId) headers.set("X-Branch-Id", tenant.branchId);

  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  const res = await fetch(`${apiBaseUrl}${normalizedPath}`, { headers });
  if (!res.ok) {
    throw new Error(`PDF export failed (${res.status})`);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename.endsWith(".pdf") ? filename : `${filename}.pdf`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
