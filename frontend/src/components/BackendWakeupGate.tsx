import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Loader2, RefreshCw, Server } from "lucide-react";
import { API_BASE_URL } from "../lib/api";

export function BackendWakeupGate({
  children,
  retryIntervalMs = 4000,
  slowThresholdMs = 1500,
}: {
  children: ReactNode;
  retryIntervalMs?: number;
  slowThresholdMs?: number;
}) {
  const [status, setStatus] = useState<"checking" | "waking" | "ready">("checking");
  const [attempts, setAttempts] = useState(1);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const probeHealth = useCallback(async (signal?: AbortSignal): Promise<boolean> => {
    try {
      const res = await fetch(`${API_BASE_URL}/health/ready`, {
        method: "GET",
        signal,
        cache: "no-store",
      });
      if (res.ok) {
        setStatus("ready");
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const slowTimer = window.setTimeout(() => {
      if (!cancelled) {
        setStatus((prev) => (prev === "checking" ? "waking" : prev));
      }
    }, slowThresholdMs);

    probeHealth(controller.signal).then((ok) => {
      window.clearTimeout(slowTimer);
      if (!cancelled && !ok) {
        setStatus("waking");
      }
    });

    return () => {
      cancelled = true;
      window.clearTimeout(slowTimer);
      controller.abort();
    };
  }, [probeHealth, slowThresholdMs]);

  useEffect(() => {
    if (status !== "waking") return;
    const secTimer = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    const retryTimer = window.setInterval(() => {
      setAttempts((prev) => prev + 1);
      void probeHealth();
    }, retryIntervalMs);

    return () => {
      window.clearInterval(secTimer);
      window.clearInterval(retryTimer);
    };
  }, [status, probeHealth, retryIntervalMs]);

  if (status === "waking") {
    return (
      <div
        role="status"
        aria-live="polite"
        className="min-h-screen bg-navy-950 flex items-center justify-center p-6 text-slate-100"
      >
        <div className="w-full max-w-md rounded-2xl border border-slate-800 bg-navy-900/90 p-7 text-center shadow-2xl space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-gold-500/30 bg-gold-500/10 text-gold-400">
            <Server className="h-6 w-6" />
          </div>
          <div className="space-y-1.5">
            <h1 className="text-base font-semibold text-white">
              Server is waking up, please wait up to 60 seconds
            </h1>
            <p className="text-xs text-slate-400 leading-relaxed">
              The Render free-tier backend spins down during idle periods. Connection will resume automatically once health checks pass.
            </p>
          </div>
          <div className="inline-flex items-center gap-2 rounded-lg border border-slate-800 bg-navy-950 px-3.5 py-2 text-xs font-mono text-sky-300">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-gold-400" />
            <span>
              Attempt #{attempts} • {elapsedSeconds}s elapsed
            </span>
          </div>
          <div>
            <button
              type="button"
              onClick={() => {
                setAttempts((prev) => prev + 1);
                void probeHealth();
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-navy-950 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-slate-800"
            >
              <RefreshCw className="h-3.5 w-3.5" /> Retry now
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (status === "checking") {
    return (
      <div className="min-h-screen bg-navy-950 flex items-center justify-center text-xs font-mono text-slate-400">
        Connecting to MOBILITYOS UAE API...
      </div>
    );
  }

  return <>{children}</>;
}
