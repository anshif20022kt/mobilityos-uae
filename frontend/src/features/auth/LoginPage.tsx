import React, { useEffect, useState } from "react";
import { Building2, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { useAuth } from "../../app/AuthContext";
import { ApiError, apiRequest } from "../../lib/api";

const DEMO_PERSONAS = [
  {
    label: "Group CEO (Superadmin)",
    scope: "All 3 Companies • 7 Branches (5 Emirates)",
    email: "tariq.almaktoum@alnoor.ae",
    password: "Group123!",
  },
  {
    label: "Group Finance Controller",
    scope: "ANPM & ANFL • All Branches",
    email: "nadia.hassan@alnoor.ae",
    password: "Finance123!",
  },
  {
    label: "Dubai Branch Manager",
    scope: "ANPM • Strictly DXB-HQ Only",
    email: "khalid.alnuaimi@alnoor.ae",
    password: "Dubai123!",
  },
  {
    label: "Northern Emirates Supervisor",
    scope: "ANAT • Sharjah & Ajman Only",
    email: "reem.almansoori@alnoor.ae",
    password: "Sharjah123!",
  },
  {
    label: "Compliance Auditor (Read-Only)",
    scope: "ANPM & ANFL • Audit Trail Access",
    email: "omar.alketbi@alnoor.ae",
    password: "Audit123!",
  },
];

export function LoginPage() {
  const { login } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [appEnv, setAppEnv] = useState<string | null>(null);
  const [quickSigningEmail, setQuickSigningEmail] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiRequest<{ environment?: string }>("/health/live")
      .then((res) => {
        if (active) setAppEnv(res.environment ?? null);
      })
      .catch(() => {
        if (active) setAppEnv(null);
      });
    return () => {
      active = false;
    };
  }, []);

  const showQuickDemoButtons = appEnv === "development" || appEnv === "demo";

  const handleQuickDemoLogin = async (demoEmail: string, demoPassword: string) => {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setError(null);
    setQuickSigningEmail(demoEmail);
    setSubmitting(true);
    try {
      await login(demoEmail, demoPassword);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to reach MOBILITYOS UAE API server.");
      }
    } finally {
      setSubmitting(false);
      setQuickSigningEmail(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email.trim(), password);
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Unable to reach MOBILITYOS UAE API server.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-navy-950 flex flex-col lg:flex-row">
      {/* Left Enterprise Overview Panel */}
      <div className="lg:w-1/2 bg-gradient-to-br from-navy-900 via-navy-950 to-charcoal-900 border-b lg:border-b-0 lg:border-r border-slate-800/80 p-8 lg:p-14 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-gold-400 to-gold-600 text-navy-950 font-bold text-base shadow-lg shadow-gold-500/20">
              M
            </div>
            <div>
              <h1 className="text-lg font-bold tracking-wide text-slate-100">
                MOBILITYOS <span className="text-gold-400">UAE</span>
              </h1>
              <p className="text-xs text-slate-400">
                Enterprise Automotive ERP, CRM & AI Operations
              </p>
            </div>
          </div>

          <div className="mt-12 max-w-lg">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-500/30 bg-gold-500/10 px-3 py-1 text-[11px] font-medium text-gold-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              Multi-Company & Emirate-Scoped Security
            </span>
            <h2 className="mt-4 text-3xl font-bold tracking-tight text-white leading-tight">
              Unified Mobility Operations Across Five Emirates
            </h2>
            <p className="mt-4 text-sm text-slate-400 leading-relaxed">
              Engineered for UAE automotive groups operating car rentals, long-term corporate
              leasing, workshop servicing, and fleet trading across Dubai, Abu Dhabi, Sharjah,
              Ajman, and Al Ain.
            </p>
          </div>
        </div>

        <div className="mt-10 grid grid-cols-2 gap-4 max-w-lg">
          <div className="rounded-xl border border-slate-800 bg-navy-900/70 p-4">
            <Building2 className="h-5 w-5 text-gold-400" />
            <div className="mt-2 text-xs font-semibold text-slate-200">Company Isolation</div>
            <div className="mt-1 text-[11px] text-slate-400">
              Strict tenant boundaries, UAE TRN & VAT settings per legal entity.
            </div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-navy-900/70 p-4">
            <Lock className="h-5 w-5 text-sky-400" />
            <div className="mt-2 text-xs font-semibold text-slate-200">Auditable RBAC</div>
            <div className="mt-1 text-[11px] text-slate-400">
              Branch-scoped permissions, JWT rotation, and immutable audit logs.
            </div>
          </div>
        </div>
      </div>

      {/* Right Authentication Form */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="rounded-2xl border border-slate-800 bg-navy-900/80 p-7 shadow-2xl">
            <h3 className="text-lg font-semibold text-white">Sign in to Operations Console</h3>
            <p className="mt-1 text-xs text-slate-400">
              Authenticate with your Al Noor Mobility Group corporate credentials.
            </p>

            {error && (
              <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Corporate Email
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@alnoor.ae"
                  className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-gold-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full rounded-lg border border-slate-700 bg-navy-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-gold-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-gradient-to-r from-gold-500 to-gold-600 py-2.5 text-sm font-semibold text-navy-950 hover:from-gold-400 hover:to-gold-500 transition-all disabled:opacity-60"
              >
                {submitting ? "Verifying Credentials..." : "Sign In"}
              </button>
            </form>
          </div>

          {/* Seeded Quick-Login Helpers (shown only in development or demo environment) */}
          {showQuickDemoButtons && (
            <div className="rounded-xl border border-slate-800/80 bg-navy-900/50 p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-300 mb-2.5">
                <span className="flex items-center gap-2">
                  <KeyRound className="h-3.5 w-3.5 text-gold-400" />
                  Quick Demo Login ({appEnv})
                </span>
                <span className="text-[10px] font-mono text-slate-500">One-Click Sign In</span>
              </div>
              <div className="space-y-1.5">
                {DEMO_PERSONAS.map((p) => {
                  const isBusy = quickSigningEmail === p.email;
                  return (
                    <button
                      key={p.email}
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleQuickDemoLogin(p.email, p.password)}
                      className="w-full text-left rounded-lg border border-slate-800 bg-navy-950/70 hover:border-gold-500/40 px-3 py-2 transition-colors flex items-center justify-between gap-2 disabled:opacity-60"
                    >
                      <div>
                        <div className="text-xs font-medium text-slate-200">{p.email}</div>
                        <div className="text-[11px] text-slate-400">
                          {p.label} • {p.scope}
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-gold-400 shrink-0">
                        {isBusy ? "Signing in..." : "Quick Login"}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
