import { useCallback, useEffect, useState } from "react";
import { API_BASE_URL } from "./api";

export interface PublicConfig {
  version: string;
  demo_mode: boolean;
  environment?: string;
  whatsapp_number?: string;
  features: {
    customer_portal: boolean;
  };
}

declare global {
  interface Window {
    __MOBILITYOS_WARMUP__?: Promise<boolean>;
    __MOBILITYOS_WARMUP_STARTED_AT__?: number;
  }
}

export type WakeupStatus = "waking" | "ready";

async function probeHealthEndpoint(): Promise<boolean> {
  try {
    const res = await fetch(`${API_BASE_URL}/health/live`, {
      method: "GET",
      cache: "no-store",
    });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}

async function fetchPublicConfig(): Promise<PublicConfig | null> {
  try {
    const res = await fetch(`${API_BASE_URL}/public/config`, {
      method: "GET",
      cache: "no-store",
    });
    if (!res?.ok) return null;
    const data = (await res.json()) as Partial<PublicConfig>;
    return {
      version: data.version ?? "2.1.0",
      demo_mode: Boolean(data.demo_mode),
      environment: data.environment,
      features: {
        customer_portal: Boolean(data.features?.customer_portal),
      },
    };
  } catch {
    return null;
  }
}

export function useBackendWarmup() {
  const [serverStatus, setServerStatus] = useState<WakeupStatus>("waking");
  const [publicConfig, setPublicConfig] = useState<PublicConfig | null>(null);

  const syncOnce = useCallback(async (): Promise<boolean> => {
    const initialWarmup =
      typeof window !== "undefined" ? window.__MOBILITYOS_WARMUP__ : undefined;
    const ok = initialWarmup ? await initialWarmup.catch(() => false) : await probeHealthEndpoint();
    if (typeof window !== "undefined") {
      window.__MOBILITYOS_WARMUP__ = undefined;
    }
    if (!ok) {
      const retryOk = await probeHealthEndpoint();
      if (!retryOk) {
        setServerStatus("waking");
        return false;
      }
    }
    setServerStatus("ready");
    const cfg = await fetchPublicConfig();
    if (cfg) {
      setPublicConfig(cfg);
    }
    return true;
  }, []);

  useEffect(() => {
    let active = true;
    let pollTimer: number | undefined;

    const run = async () => {
      const ready = await syncOnce();
      if (!active || ready) return;
      pollTimer = window.setInterval(async () => {
        const ok = await probeHealthEndpoint();
        if (!active) return;
        if (ok) {
          setServerStatus("ready");
          const cfg = await fetchPublicConfig();
          if (active && cfg) setPublicConfig(cfg);
          if (pollTimer !== undefined) {
            window.clearInterval(pollTimer);
            pollTimer = undefined;
          }
        }
      }, 3000);
    };

    void run();

    return () => {
      active = false;
      if (pollTimer !== undefined) window.clearInterval(pollTimer);
    };
  }, [syncOnce]);

  const ensureServerAwake = useCallback(
    async (options?: {
      maxWaitMs?: number;
      retryMs?: number;
      onWaiting?: (elapsedSeconds: number) => void;
    }): Promise<boolean> => {
      const maxWaitMs = options?.maxWaitMs ?? 90_000;
      const retryMs = options?.retryMs ?? 2_500;
      if (serverStatus === "ready") return true;

      const immediate = await probeHealthEndpoint();
      if (immediate) {
        setServerStatus("ready");
        const cfg = await fetchPublicConfig();
        if (cfg) setPublicConfig(cfg);
        return true;
      }

      const started = Date.now();
      options?.onWaiting?.(0);
      while (Date.now() - started < maxWaitMs) {
        const elapsed = Math.floor((Date.now() - started) / 1000);
        options?.onWaiting?.(elapsed);
        await new Promise((resolve) => window.setTimeout(resolve, retryMs));
        const ok = await probeHealthEndpoint();
        if (ok) {
          setServerStatus("ready");
          const cfg = await fetchPublicConfig();
          if (cfg) setPublicConfig(cfg);
          return true;
        }
      }
      return false;
    },
    [serverStatus],
  );

  return {
    serverStatus,
    publicConfig,
    ensureServerAwake,
  };
}
