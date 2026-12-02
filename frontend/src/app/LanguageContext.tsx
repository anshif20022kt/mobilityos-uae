import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";

export type AppLanguage = "en" | "ar";

const STORAGE_KEY = "mobilityos_lang";

const TRANSLATIONS: Record<AppLanguage, Record<string, string>> = {
  en: {
    "nav.groupTitle": "Enterprise Modules (12)",
    "nav.commandCentre": "Command Centre",
    "nav.analytics": "Analytics & BI",
    "nav.organization": "Organization & Emirates",
    "nav.crm": "CRM & Corporate Sales",
    "nav.fleet": "Fleet & Asset Registry",
    "nav.rentals": "Rentals & Leasing",
    "nav.finance": "Finance & VAT Ledger",
    "nav.workshop": "Workshop & Servicing",
    "nav.procurement": "Procurement & Parts",
    "nav.hr": "HR, Labour & WPS",
    "nav.identity": "Identity & RBAC Matrix",
    "nav.documents": "Document Intelligence (OCR)",
    "nav.automation": "Automation & Approvals",
    "nav.aiAgents": "AI Agents & ERP Sync",
    "nav.audit": "Security & Audit",
    "shell.signOut": "Sign out",
    "shell.allBranches": "All Authorized Branches",
    "dash.eyebrow": "Executive Command Centre",
    "dash.activeScope": "Active Scope",
    "dash.primaryCurrency": "Primary Currency",
    "dash.kpi.branches": "Accessible Emirate Branches",
    "dash.kpi.workforce": "Active Workforce & Cost Centers",
    "dash.kpi.vat": "UAE VAT & Trade Compliance",
    "dash.kpi.audit": "Security & Audit Events",
    "dash.emirateChart": "UAE Emirate Footprint & Operational Coverage",
    "dash.recentAudit": "Recent Security & Audit Events",
    "docs.title": "Document OCR & UAE Compliance Intake",
    "docs.subtitle":
      "Ingest invoices, Emirates IDs, UAE Trade Licences, Mulkiya cards & insurance policies with automated ara+eng OCR extraction",
    "docs.uploadHeading": "Upload & Extract Document",
    "docs.loadSample": "Load UAE sample document",
    "docs.uploadBtn": "Upload & Extract",
    "docs.tableHeading": "Documents",
    "docs.col.title": "Title / Doc #",
    "docs.col.type": "Type",
    "docs.col.status": "Status",
    "docs.col.branch": "Branch",
    "docs.col.confidence": "OCR Confidence",
    "docs.col.uploadedBy": "Uploaded By",
    "docs.col.uploadedAt": "Uploaded At",
    "docs.col.actions": "Actions",
    "docs.viewFields": "View fields",
    "docs.verify": "Verify",
    "fleet.title": "Fleet & Asset Management",
    "fleet.subtitle":
      "UAE VIN registry, Mulkiya & insurance compliance, Salik/fines, branch transfers & telematics.",
    "fleet.registerBtn": "Register Vehicle",
    "fleet.kpi.units": "Total Fleet Units",
    "fleet.kpi.util": "Live Utilization",
    "fleet.kpi.maint": "Fuel & Maintenance",
    "fleet.kpi.salik": "Salik & Traffic Fines",
    "fleet.registry": "Vehicle Registry",
    "fleet.telematics": "GPS / Telematics Interface",
  },
  ar: {
    "nav.groupTitle": "وحدات المؤسسة (12)",
    "nav.commandCentre": "مركز القيادة التنفيذي",
    "nav.analytics": "التحليلات وذكاء الأعمال",
    "nav.organization": "الهيكل التنظيمي والإمارات",
    "nav.crm": "إدارة العملاء والمبيعات",
    "nav.fleet": "الأسطول والأصول",
    "nav.rentals": "التأجير والعقود",
    "nav.finance": "المالية وضريبة القيمة المضافة",
    "nav.workshop": "الورشة والصيانة",
    "nav.procurement": "المشتريات وقطع الغيار",
    "nav.hr": "الموارد البشرية ونظام حماية الأجور",
    "nav.identity": "الهوية والصلاحيات",
    "nav.documents": "الوثائق والتعرف الضوئي (OCR)",
    "nav.automation": "الأتمتة والموافقات",
    "nav.aiAgents": "وكلاء الذكاء الاصطناعي وERP",
    "nav.audit": "الأمن والتدقيق",
    "shell.signOut": "تسجيل الخروج",
    "shell.allBranches": "جميع الفروع المصرح بها",
    "dash.eyebrow": "مركز القيادة التنفيذي",
    "dash.activeScope": "النطاق النشط",
    "dash.primaryCurrency": "العملة الأساسية",
    "dash.kpi.branches": "الفروع المتاحة بالإمارات",
    "dash.kpi.workforce": "القوى العاملة ومراكز التكلفة",
    "dash.kpi.vat": "الامتثال الضريبي والتراخيص",
    "dash.kpi.audit": "أحداث الأمن والتدقيق",
    "dash.emirateChart": "التوزيع الجغرافي عبر الإمارات",
    "dash.recentAudit": "أحدث سجلات الأمن والتدقيق",
    "docs.title": "التعرف الضوئي على الوثائق والامتثال الإماراتي",
    "docs.subtitle":
      "استيراد الفواتير والهوية الإماراتية والرخص التجارية والملكية والتأمين مع استخراج البيانات بالعربية والإنجليزية",
    "docs.uploadHeading": "رفع واستخراج الوثيقة",
    "docs.loadSample": "تحميل وثيقة إماراتية نموذجية",
    "docs.uploadBtn": "رفع واستخراج البيانات",
    "docs.tableHeading": "سجل الوثائق",
    "docs.col.title": "العنوان / الرقم",
    "docs.col.type": "النوع",
    "docs.col.status": "الحالة",
    "docs.col.branch": "الفرع",
    "docs.col.confidence": "دقة الاستخراج",
    "docs.col.uploadedBy": "تم الرفع بواسطة",
    "docs.col.uploadedAt": "تاريخ الرفع",
    "docs.col.actions": "الإجراءات",
    "docs.viewFields": "عرض الحقول",
    "docs.verify": "اعتماد",
    "fleet.title": "إدارة الأسطول والمركبات",
    "fleet.subtitle":
      "سجل المركبات، صلاحية الملكية والتأمين، سالك والمخالفات، تحويل الفروع والتتبع عن بُعد.",
    "fleet.registerBtn": "تسجيل مركبة جديدة",
    "fleet.kpi.units": "إجمالي مركبات الأسطول",
    "fleet.kpi.util": "معدل التشغيل الفعلي",
    "fleet.kpi.maint": "مصروفات الوقود والصيانة",
    "fleet.kpi.salik": "سالك والمخالفات المرورية",
    "fleet.registry": "سجل المركبات",
    "fleet.telematics": "واجهة التتبع والملاحة",
  },
};

interface LanguageContextValue {
  lang: AppLanguage;
  isRtl: boolean;
  setLanguage: (lang: AppLanguage) => void;
  toggleLanguage: () => void;
  t: (key: string, fallback?: string) => string;
}

const LanguageContext = createContext<LanguageContextValue>({
  lang: "en",
  isRtl: false,
  setLanguage: () => undefined,
  toggleLanguage: () => undefined,
  t: (key, fallback) => TRANSLATIONS.en[key] ?? fallback ?? key,
});

export function LanguageProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<AppLanguage>(() => {
    try {
      const saved = window.localStorage.getItem(STORAGE_KEY);
      return saved === "ar" ? "ar" : "en";
    } catch {
      return "en";
    }
  });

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
    (key: string, fallback?: string) => {
      return TRANSLATIONS[lang][key] ?? TRANSLATIONS.en[key] ?? fallback ?? key;
    },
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
