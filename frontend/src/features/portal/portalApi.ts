import { API_BASE_URL, ApiError } from "../../lib/api";
import type { PortalCustomer } from "../../types/api";

export const PORTAL_TOKEN_KEY = "mobilityos_portal_token";
export const PORTAL_CUSTOMER_KEY = "mobilityos_portal_customer";

export function getPortalToken(): string | null {
  try {
    return window.localStorage.getItem(PORTAL_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function getStoredPortalCustomer(): PortalCustomer | null {
  try {
    const raw = window.localStorage.getItem(PORTAL_CUSTOMER_KEY);
    return raw ? (JSON.parse(raw) as PortalCustomer) : null;
  } catch {
    return null;
  }
}

export function savePortalSession(token: string, customer: PortalCustomer): void {
  window.localStorage.setItem(PORTAL_TOKEN_KEY, token);
  window.localStorage.setItem(PORTAL_CUSTOMER_KEY, JSON.stringify(customer));
}

export function clearPortalSession(): void {
  window.localStorage.removeItem(PORTAL_TOKEN_KEY);
  window.localStorage.removeItem(PORTAL_CUSTOMER_KEY);
}

export async function portalRequest<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const token = options.token !== undefined ? options.token : getPortalToken();
  const headers = new Headers(options.headers || {});
  if (!(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  if (token) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (!res.ok) {
    let code = "HTTP_ERROR";
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.error) {
        code = data.error.code || code;
        message = data.error.message || message;
      } else if (data?.detail) {
        message = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // ignore non-json
    }
    if (res.status === 401) {
      clearPortalSession();
    }
    throw new ApiError(message, res.status, code);
  }
  return (await res.json()) as T;
}
