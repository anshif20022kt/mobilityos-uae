import { describe, expect, it, vi } from "vitest";
import { ApiError, apiRequest } from "../api";

describe("apiRequest tenant header injection & error handling", () => {
  it("injects Authorization, X-Company-Id and X-Branch-Id headers", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ status: "ok" }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const res = await apiRequest<{ status: string }>("/health/live", {
      tenant: {
        accessToken: "jwt-123",
        companyId: "comp-abc",
        branchId: "br-xyz",
      },
    });
    expect(res.status).toBe("ok");
    const [, init] = fetchMock.mock.calls[0];
    const headers = init.headers as Headers;
    expect(headers.get("Authorization")).toBe("Bearer jwt-123");
    expect(headers.get("X-Company-Id")).toBe("comp-abc");
    expect(headers.get("X-Branch-Id")).toBe("br-xyz");
    vi.unstubAllGlobals();
  });

  it("throws structured ApiError on 403 tenant denial", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
        json: async () => ({
          error: {
            code: "TENANT_ACCESS_DENIED",
            message: "Forbidden company access",
            request_id: "req_123",
          },
        }),
      })
    );

    await expect(apiRequest("/analytics/overview")).rejects.toMatchObject({
      name: "Error",
      status: 403,
      code: "TENANT_ACCESS_DENIED",
    });
    expect(ApiError).toBeDefined();
    vi.unstubAllGlobals();
  });
});
