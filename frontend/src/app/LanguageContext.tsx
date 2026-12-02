import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import arDict from "../i18n/ar.json";
import enDict from "../i18n/en.json";

export type AppLanguage = "en" | "ar";

const STORAGE_KEY = "mobilityos_lang";

type Dictionary = Record<string, string>;

const DICTIONARIES: Record<AppLanguage, Dictionary> = {
  en: enDict,
  ar: arDict,
};

type TranslationVars = Record<string, string | number>;

interface LanguageContextValue {
  lang: AppLanguage;
  isRtl: boolean;
  setLanguage: (lang: AppLanguage) => void;
  toggleLanguage: () => void;
  t: (key: string, fallbackOrVars?: string | TranslationVars, maybeVars?: TranslationVars) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: "en",
  isRtl: false,
  setLanguage: () => undefined,
  toggleLanguage: () => undefined,
  t: (key, fallbackOrVars, maybeVars) =>
    translateFromDict("en", key, fallbackOrVars, maybeVars),
});

function translateFromDict(
  lang: AppLanguage,
  key: string,
  fallbackOrVars?: string | TranslationVars,
  maybeVars?: TranslationVars,
): string {
  const fallback = typeof fallbackOrVars === "string" ? fallbackOrVars : undefined;
  const vars = typeof fallbackOrVars === "object" && fallbackOrVars !== null ? fallbackOrVars : maybeVars;
  let template = DICTIONARIES[lang][key] ?? DICTIONARIES.en[key] ?? fallback ?? key;
  if (vars) {
    for (const [varKey, varVal] of Object.entries(vars)) {
      template = template.replace(new RegExp(`\\{${varKey}\\}`, "g"), String(varVal));
    }
  }
  return template;
}

function readInitialLanguage(): AppLanguage {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (saved === "ar" || saved === "en") return saved;
  } catch {
    // ignore storage access errors
  }
  return document.documentElement.lang === "ar" ? "ar" : "en";
}

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(readInitialLanguage);

  useEffect(() => {
    document.documentElement.dir = lang === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = lang;
    try {
      window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
      // ignore storage quota errors
    }
  }, [lang]);

  const setLanguage = useCallback((next: AppLanguage) => {
    setLangState(next);
  }, []);

  const toggleLanguage = useCallback(() => {
    setLangState((prev) => (prev === "en" ? "ar" : "en"));
  }, []);

  const t = useCallback(
    (key: string, fallbackOrVars?: string | TranslationVars, maybeVars?: TranslationVars) =>
      translateFromDict(lang, key, fallbackOrVars, maybeVars),
    [lang],
  );

  return (
    <LanguageContext.Provider value={{ lang, isRtl: lang === "ar", setLanguage, toggleLanguage, t }}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage() {
  return useContext(LanguageContext);
}
