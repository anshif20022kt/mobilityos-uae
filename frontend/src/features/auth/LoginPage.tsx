import React, { useState } from "react";
import { ArrowLeft, Building2, KeyRound, Loader2, Lock, ShieldCheck } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { LanguageToggleButton } from "../../components/ShellWidgets";
import { ApiError } from "../../lib/api";
import { useBackendWarmup } from "../../lib/backendWarmup";

const DEMO_PERSONAS = [
  {
    key: "ceo",
    label: "Group CEO (Superadmin)",
    scope: "All 3 Companies • 7 Branches (5 Emirates)",
    email: "tariq.almaktoum@alnoor.ae",
  },
  {
    key: "finance",
    label: "Group Finance Controller",
    scope: "ANPM & ANFL • All Branches",
    email: "nadia.hassan@alnoor.ae",
  },
  {
    key: "dxb",
    label: "Dubai Branch Manager",
    scope: "ANPM • Strictly DXB-HQ Only",
    email: "khalid.alnuaimi@alnoor.ae",
  },
  {
    key: "north",
    label: "Northern Emirates Supervisor",
    scope: "ANAT • Sharjah & Ajman Only",
    email: "reem.almansoori@alnoor.ae",
  },
  {
    key: "auditor",
    label: "Compliance Auditor (Read-Only)",
    scope: "ANPM & ANFL • Audit Trail Access",
    email: "omar.alketbi@alnoor.ae",
  },
];

export function LoginPage() {
  const { login, demoLogin } = useAuth();
  const { t, isRtl } = useLanguage();
  const navigate = useNavigate();
  const { serverStatus, publicConfig, ensureServerAwake } = useBackendWarmup();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [quickSigningEmail, setQuickSigningEmail] = useState<string | null>(null);
  const [wakingSeconds, setWakingSeconds] = useState<number | null>(null);

  const showQuickDemoButtons =
    publicConfig !== null
      ? publicConfig.demo_mode ||
        publicConfig.environment === "development" ||
        publicConfig.environment === "demo"
      : import.meta.env.DEV;

  const waitForReadyBeforeAuth = async (): Promise<boolean> => {
    if (serverStatus === "ready") return true;
    setWakingSeconds(0);
    const awake = await ensureServerAwake({
      maxWaitMs: 90_000,
      retryMs: 2_500,
      onWaiting: (elapsed) => setWakingSeconds(elapsed),
    });
    setWakingSeconds(null);
    return awake;
  };

  const handleQuickDemoLogin = async (demoEmail: string) => {
    setEmail(demoEmail);
    setError(null);
    setQuickSigningEmail(demoEmail);
    setSubmitting(true);
    try {
      const awake = await waitForReadyBeforeAuth();
      if (!awake) {
        setError(t("login.wakeFailed"));
        return;
      }
      await demoLogin(demoEmail);
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(t("login.unreachable"));
      }
    } finally {
      setSubmitting(false);
      setQuickSigningEmail(null);
      setWakingSeconds(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const awake = await waitForReadyBeforeAuth();
      if (!awake) {
        setError(t("login.wakeFailed"));
        return;
      }
      await login(email.trim(), password);
      navigate("/", { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError(t("login.unreachable"));
      }
    } finally {
      setSubmitting(false);
      setWakingSeconds(null);
    }
  };

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="min-h-screen bg-navy-950 flex flex-col lg:flex-row">
      {/* Enterprise Overview Panel */}
      <div className="lg:w-1/2 bg-gradient-to-br from-navy-900 via-navy-950 to-charcoal-900 border-b lg:border-b-0 lg:border-e border-slate-800/80 p-8 lg:p-14 flex flex-col justify-between">
        <div>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-gradient-to-br from-gold-400 to-gold-600 text-navy-950 font-bold text-base shadow-lg shadow-gold-500/20">
                M
              </div>
              <div>
                <h1 className="text-lg font-bold tracking-wide text-slate-100">
                  <bdi dir="ltr">
                    MOBILITYOS <span className="text-gold-400">UAE</span>
                  </bdi>
                </h1>
                <p className="text-xs text-slate-400">{t("login.tagline")}</p>
              </div>
            </div>
            <LanguageToggleButton />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => navigate("/")}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-gold-400"
            >
              <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
              {t("login.backToLanding")}
            </button>
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-medium ${
                serverStatus === "ready"
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
                  : "border-amber-500/35 bg-amber-500/10 text-amber-300"
              }`}
            >
              {serverStatus === "ready" ? t("landing.serverReady") : t("landing.serverWaking")}
            </span>
          </div>

          <div className="mt-10 max-w-lg">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-gold-500/30 bg-gold-500/10 px-3 py-1 text-[11px] font-medium text-gold-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              {t("login.securityBadge")}
            </span>
            <h2 className="mt-4 text-3xl font-bold tracking-tight text-white leading-tight">
              {t("login.heroTitle")}
            </h2>
            <p className="mt-4 text-sm text-slate-400 leading-relaxed">{t("login.heroDesc")}</p>
          </div>
        </div>

        <div className="mt-10 grid grid-cols-2 gap-4 max-w-lg">
          <div className="rounded-xl border border-slate-800 bg-navy-900/70 p-4">
            <Building2 className="h-5 w-5 text-gold-400" />
            <div className="mt-2 text-xs font-semibold text-slate-200">{t("login.card1Title")}</div>
            <div className="mt-1 text-[11px] text-slate-400">{t("login.card1Desc")}</div>
          </div>
          <div className="rounded-xl border border-slate-800 bg-navy-900/70 p-4">
            <Lock className="h-5 w-5 text-sky-400" />
            <div className="mt-2 text-xs font-semibold text-slate-200">{t("login.card2Title")}</div>
            <div className="mt-1 text-[11px] text-slate-400">{t("login.card2Desc")}</div>
          </div>
        </div>
      </div>

      {/* Authentication Form */}
      <div className="lg:w-1/2 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-md space-y-6">
          <div className="rounded-2xl border border-slate-800 bg-navy-900/80 p-7 shadow-2xl">
            <h3 className="text-lg font-semibold text-white">{t("login.formTitle")}</h3>
            <p className="mt-1 text-xs text-slate-400">{t("login.formSubtitle")}</p>

            {wakingSeconds !== null && (
              <div
                role="status"
                aria-live="polite"
                className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200 flex items-center gap-2.5"
              >
                <Loader2 className="h-4 w-4 animate-spin text-gold-400 shrink-0" />
                <div>
                  <div className="font-semibold">{t("login.wakingInline")}</div>
                  <div className="text-[11px] text-amber-300/80">
                    {t("login.wakeRetryElapsed", { seconds: wakingSeconds })}
                  </div>
                </div>
              </div>
            )}

            {error && (
              <div className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  {t("login.emailLabel")}
                </label>
                <input
                  type="email"
                  dir="ltr"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@alnoor.ae"
                  className="w-full text-start rounded-lg border border-slate-700 bg-navy-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-gold-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-300 mb-1.5">
                  {t("login.passwordLabel")}
                </label>
                <input
                  type="password"
                  dir="ltr"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full text-start rounded-lg border border-slate-700 bg-navy-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-gold-500 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-gradient-to-r from-gold-500 to-gold-600 py-2.5 text-sm font-semibold text-navy-950 hover:from-gold-400 hover:to-gold-500 transition-all disabled:opacity-60"
              >
                {submitting ? t("login.verifying") : t("login.submit")}
              </button>
            </form>
          </div>

          {/* Seeded Demo Accounts (shown when public config demo_mode is true or in development build) */}
          {showQuickDemoButtons && (
            <div className="rounded-xl border border-slate-800/80 bg-navy-900/50 p-4">
              <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-300 mb-2.5">
                <span className="flex items-center gap-2">
                  <KeyRound className="h-3.5 w-3.5 text-gold-400" />
                  {t("login.quickDemoTitle")}
                </span>
                <span className="text-[10px] font-mono text-slate-500">{t("login.oneClick")}</span>
              </div>
              <div className="space-y-1.5">
                {DEMO_PERSONAS.map((p) => {
                  const isBusy = quickSigningEmail === p.email;
                  return (
                    <button
                      key={p.email}
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleQuickDemoLogin(p.email)}
                      className="w-full text-start rounded-lg border border-slate-800 bg-navy-950/70 hover:border-gold-500/40 px-3 py-2 transition-colors flex items-center justify-between gap-2 disabled:opacity-60"
                    >
                      <div>
                        <div className="text-xs font-medium text-slate-200">
                          <bdi dir="ltr">{p.email}</bdi>
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {t(`login.role.${p.key}`, p.label)} • {t(`login.scope.${p.key}`, p.scope)}
                        </div>
                      </div>
                      <span className="text-[10px] font-mono text-gold-400 shrink-0">
                        {isBusy ? t("login.signingIn") : t("login.quickLoginBtn")}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <p className="text-center text-[11px] text-slate-500">{t("landing.synthDisclaimer")}</p>
        </div>
      </div>
    </div>
  );
}
