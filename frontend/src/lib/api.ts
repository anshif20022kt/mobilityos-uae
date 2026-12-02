export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/$/, "") || "http://localhost:8000/api/v1";

export class ApiError extends Error {
  status: number;
  code: string;
  requestId?: string;

  constructor(message: string, status: number, code: string, requestId?: string) {
    super(message);
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

export interface TenantHeaders {
  accessToken?: string | null;
  companyId?: string | null;
  branchId?: string | null;
}

export async function apiRequest<T>(
  path: string,
  options: RequestInit & { tenant?: TenantHeaders } = {}
): Promise<T> {
  const { tenant, headers: customHeaders, ...rest } = options;
  const headers = new Headers(customHeaders);
  if (!headers.has("Content-Type") && rest.body) {
    headers.set("Content-Type", "application/json");
  }
  if (tenant?.accessToken) {
    headers.set("Authorization", `Bearer ${tenant.accessToken}`);
  }
  if (tenant?.companyId) {
    headers.set("X-Company-Id", tenant.companyId);
  }
  if (tenant?.branchId) {
    headers.set("X-Branch-Id", tenant.branchId);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers,
  });

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let code = `HTTP_${response.status}`;
    let requestId: string | undefined;
    try {
      const data = await response.json();
      if (data?.error) {
        message = data.error.message || message;
        code = data.error.code || code;
        requestId = data.error.request_id;
      }
    } catch {
      // Non-JSON response
    }
    throw new ApiError(message, response.status, code, requestId);
  }

  if (response.status === 204) {
    return undefined as T;
  }
  return (await response.json()) as T;
}
