import React, { useState } from "react";
import {
  ArrowLeft,
  Building2,
  Check,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Lock,
  ShieldCheck,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../app/AuthContext";
import { useLanguage } from "../../app/LanguageContext";
import { LanguageToggleButton } from "../../components/ShellWidgets";
import { ApiError } from "../../lib/api";
import { useBackendWarmup } from "../../lib/backendWarmup";

const DEMO_PERSONAS = [
  {
    no: 1,
    key: "ceo",
    label: "Group CEO (Superadmin)",
    scope: "All 3 Companies • 7 Branches (5 Emirates)",
    email: "tariq.almaktoum@alnoor.ae",
    password: "Group123!",
  },
  {
    no: 2,
    key: "finance",
    label: "Group Finance Controller",
    scope: "ANPM & ANFL • All Branches",
    email: "nadia.hassan@alnoor.ae",
    password: "Finance123!",
  },
  {
    no: 3,
    key: "dxb",
    label: "Dubai Branch Manager",
    scope: "ANPM • Strictly DXB-HQ Only",
    email: "khalid.alnuaimi@alnoor.ae",
    password: "Dubai123!",
  },
  {
    no: 4,
    key: "north",
    label: "Northern Emirates Supervisor",
    scope: "ANAT • Sharjah & Ajman Only",
    email: "reem.almansoori@alnoor.ae",
    password: "Sharjah123!",
  },
  {
    no: 5,
    key: "auditor",
    label: "Compliance Auditor (Read-Only)",
    scope: "ANPM & ANFL • Audit Trail Access",
    email: "omar.alketbi@alnoor.ae",
    password: "Audit123!",
  },
] as const;

export function LoginPage() {
  const { login } = useAuth();
  const { t, isRtl } = useLanguage();
  const navigate = useNavigate();
  const { serverStatus, publicConfig, ensureServerAwake } = useBackendWarmup();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [quickSigningEmail, setQuickSigningEmail] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const [wakingSeconds, setWakingSeconds] = useState<number | null>(null);

  const showDemoAccountsTable =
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

  const performLogin = async (targetEmail: string, targetPassword: string) => {
    setError(null);
    setSubmitting(true);
    try {
      const awake = await waitForReadyBeforeAuth();
      if (!awake) {
        setError(t("login.wakeFailed"));
        return;
      }
      await login(targetEmail.trim(), targetPassword);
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

  const handleRowCredentialClick = async (demoEmail: string, demoPassword: string) => {
    setEmail(demoEmail);
    setPassword(demoPassword);
    setQuickSigningEmail(demoEmail);
    await performLogin(demoEmail, demoPassword);
  };

  const handleCopyCredential = async (e: React.MouseEvent, demoEmail: string, demoPassword: string) => {
    e.stopPropagation();
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(`${demoEmail}\n${demoPassword}`);
      }
    } catch {
      // Clipboard API unavailable in restricted contexts
    }
    setEmail(demoEmail);
    setPassword(demoPassword);
    setCopiedEmail(demoEmail);
    window.setTimeout(() => {
      setCopiedEmail((curr) => (curr === demoEmail ? null : curr));
    }, 1800);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performLogin(email, password);
  };

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="min-h-screen bg-navy-950 flex flex-col lg:flex-row">
      {/* Enterprise Overview Panel */}
      <div className="lg:w-5/12 bg-gradient-to-br from-navy-900 via-navy-950 to-charcoal-900 border-b lg:border-b-0 lg:border-e border-slate-800/80 p-8 lg:p-12 flex flex-col justify-between">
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
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-500 rounded px-1 py-0.5"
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

        <div className="mt-10 grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-lg">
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

      {/* Authentication Form + Demo Accounts Table */}
      <div className="lg:w-7/12 flex items-center justify-center p-6 sm:p-10">
        <div className="w-full max-w-2xl space-y-6">
          <div className="rounded-2xl border border-slate-800 bg-navy-900/80 p-6 sm:p-7 shadow-2xl max-w-md mx-auto">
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
              <div
                role="alert"
                className="mt-4 rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-300"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-5 space-y-4">
              <div>
                <label htmlFor="admin-login-email" className="block text-xs font-medium text-slate-300 mb-1.5">
                  {t("login.emailLabel")}
                </label>
                <input
                  id="admin-login-email"
                  type="email"
                  dir="ltr"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@alnoor.ae"
                  className="w-full text-start rounded-lg border border-slate-700 bg-navy-950 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-gold-500 focus:outline-none focus:ring-1 focus:ring-gold-500"
                />
              </div>
              <div>
                <label htmlFor="admin-login-password" className="block text-xs font-medium text-slate-300 mb-1.5">
                  {t("login.passwordLabel")}
                </label>
                <div className="relative">
                  <input
                    id="admin-login-password"
                    type={showPassword ? "text" : "password"}
                    dir="ltr"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full text-start rounded-lg border border-slate-700 bg-navy-950 ps-3.5 pe-10 py-2.5 text-sm text-white placeholder-slate-500 focus:border-gold-500 focus:outline-none focus:ring-1 focus:ring-gold-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? t("login.hidePassword") : t("login.showPassword")}
                    aria-pressed={showPassword}
                    className="absolute inset-y-0 end-0 flex items-center px-3 text-slate-400 hover:text-gold-400 focus:outline-none focus:text-gold-400"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>
              <button
                type="submit"
                disabled={submitting}
                className="w-full rounded-lg bg-gradient-to-r from-gold-500 to-gold-600 py-2.5 text-sm font-semibold text-navy-950 hover:from-gold-400 hover:to-gold-500 transition-all disabled:opacity-60 focus:outline-none focus:ring-2 focus:ring-gold-400"
              >
                {submitting ? t("login.verifying") : t("login.submit")}
              </button>
            </form>
          </div>

          {/* Seeded Demo Accounts Table (shown when public config demo_mode is true or in development) */}
          {showDemoAccountsTable && (
            <div className="rounded-2xl border border-slate-800/90 bg-navy-900/70 p-4 sm:p-5 shadow-xl">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                <div>
                  <h4 className="flex items-center gap-2 text-xs font-semibold text-white">
                    <KeyRound className="h-3.5 w-3.5 text-gold-400" />
                    {t("login.demoTableTitle")}
                  </h4>
                  <p className="mt-0.5 text-[11px] text-slate-400">{t("login.demoTableHint")}</p>
                </div>
                <span className="rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-medium text-amber-300">
                  {t("login.syntheticBadge")}
                </span>
              </div>

              <div className="overflow-x-auto rounded-xl border border-slate-800 bg-navy-950/80">
                <table className="w-full text-start text-xs">
                  <thead className="border-b border-slate-800 bg-navy-900/80 text-[11px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="py-2.5 px-3 text-start">{t("login.colNo")}</th>
                      <th className="py-2.5 px-3 text-start">{t("login.colEmail")}</th>
                      <th className="py-2.5 px-3 text-start">{t("login.colPassword")}</th>
                      <th className="py-2.5 px-3 text-start">{t("login.colRole")}</th>
                      <th className="py-2.5 px-3 text-end">{t("login.colCopy")}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70">
                    {DEMO_PERSONAS.map((p) => {
                      const isBusy = quickSigningEmail === p.email;
                      const isCopied = copiedEmail === p.email;
                      return (
                        <tr
                          key={p.email}
                          onClick={() => {
                            if (!submitting) void handleRowCredentialClick(p.email, p.password);
                          }}
                          className="cursor-pointer hover:bg-gold-500/10 transition-colors"
                        >
                          <td className="py-2.5 px-3 font-mono text-slate-400">
                            <bdi dir="ltr">{p.no}</bdi>
                          </td>
                          <td className="py-2.5 px-3">
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleRowCredentialClick(p.email, p.password);
                              }}
                              className="font-mono text-xs font-medium text-sky-300 hover:text-gold-300 text-start focus:outline-none focus:underline disabled:opacity-60"
                            >
                              <bdi dir="ltr">{p.email}</bdi>
                            </button>
                            {isBusy && (
                              <span className="ms-2 text-[10px] font-mono text-gold-400">
                                {t("login.signingIn")}
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-slate-200">
                            <bdi dir="ltr">{p.password}</bdi>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-200">{t(`login.role.${p.key}`, p.label)}</div>
                            <div className="text-[10px] text-slate-400">{t(`login.scope.${p.key}`, p.scope)}</div>
                          </td>
                          <td className="py-2.5 px-3 text-end">
                            <button
                              type="button"
                              aria-label={`Copy credentials for ${p.email}`}
                              onClick={(e) => void handleCopyCredential(e, p.email, p.password)}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-700 bg-navy-900 px-2 py-1 text-[10px] font-medium text-slate-200 hover:border-gold-500/50 hover:text-gold-300 focus:outline-none focus:ring-1 focus:ring-gold-500"
                            >
                              {isCopied ? (
                                <>
                                  <Check className="h-3 w-3 text-emerald-400" />
                                  <span>{t("login.copied")}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="h-3 w-3" />
                                  <span>{t("login.copyBtn")}</span>
                                </>
                              )}
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="mt-2.5 text-[11px] text-slate-400">{t("login.syntheticNote")}</p>
            </div>
          )}

          <p className="text-center text-[11px] text-slate-500">{t("landing.synthDisclaimer")}</p>
        </div>
      </div>
    </div>
  );
}
