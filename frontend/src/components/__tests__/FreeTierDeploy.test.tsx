import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveViteBase } from "../../lib/deployConfig";
import { BackendWakeupGate } from "../BackendWakeupGate";

describe("Free-tier GitHub Pages & Render Deployment Helpers", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("sets Vite base to /mobilityos-uae/ only on production build", () => {
    expect(resolveViteBase("build")).toBe("/mobilityos-uae/");
    expect(resolveViteBase("serve")).toBe("/");
  });

  it("shows wake-up screen when backend is unreachable and recovers automatically when ready", async () => {
    let attempts = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() => {
        attempts += 1;
        if (attempts === 1) {
          return Promise.resolve(new Response(JSON.stringify({ status: "degraded" }), { status: 503 }));
        }
        return Promise.resolve(new Response(JSON.stringify({ status: "ready" }), { status: 200 }));
      }),
    );

    render(
      <BackendWakeupGate retryIntervalMs={10000} slowThresholdMs={10000}>
        <div>App Ready</div>
      </BackendWakeupGate>,
    );

    await waitFor(() => {
      expect(screen.getByText(/Server is waking up, please wait up to 60 seconds/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Retry now/i }));
    await waitFor(() => {
      expect(screen.getByText("App Ready")).toBeInTheDocument();
    });
  });
});
