import { useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, MessageCircle, Send, UserCheck, X } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useLanguage } from "../../app/LanguageContext";
import type { PortalChatMessage } from "../../types/api";
import { portalRequest } from "./portalApi";

export function PortalAssistantWidget() {
  const { t, lang, isRtl } = useLanguage();
  const navigate = useNavigate();
  const location = useLocation();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);

  const { data: messages = [] } = useQuery({
    queryKey: ["portal-chat-history"],
    queryFn: () => portalRequest<PortalChatMessage[]>("/portal/chat?session_id=default"),
    enabled: open,
  });

  const sendMut = useMutation({
    mutationFn: (text: string) =>
      portalRequest<PortalChatMessage[]>("/portal/chat", {
        method: "POST",
        body: JSON.stringify({
          message: text,
          session_id: "default",
          language: "auto",
        }),
      }),
    onSuccess: async (updatedMsgs) => {
      setInput("");
      await qc.invalidateQueries({ queryKey: ["portal-chat-history"] });
      await qc.invalidateQueries({ queryKey: ["portal-enquiries"] });
      const latest = Array.isArray(updatedMsgs) ? updatedMsgs[updatedMsgs.length - 1] : undefined;
      const catAction = latest?.suggested_actions?.find((a) =>
        Boolean(a.route && a.route.startsWith("/portal/cars?category=")),
      );
      if (catAction?.route && location.pathname.startsWith("/portal/cars")) {
        navigate(catAction.route, { replace: true });
      }
    },
  });

  useEffect(() => {
    if (open && typeof endRef.current?.scrollIntoView === "function") {
      endRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, open, sendMut.isPending]);

  const handleSend = (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || sendMut.isPending) return;
    sendMut.mutate(trimmed);
  };

  const quickChips =
    lang === "ar"
      ? ["ما السيارات المتاحة في دبي؟", "أسعار الصيانة", "المستندات المطلوبة", "تحدث مع موظف"]
      : ["What SUVs are available?", "Service prices", "Documents required", "Talk to a human"];

  return (
    <div dir={isRtl ? "rtl" : "ltr"} className="fixed bottom-5 end-5 z-40">
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label={t("portal.assistant.title")}
          className="inline-flex items-center gap-2 rounded-full bg-gradient-to-r from-gold-500 to-gold-400 px-4 py-3 text-xs font-bold text-navy-950 shadow-2xl shadow-gold-500/25 hover:scale-105 transition-transform"
        >
          <MessageCircle className="h-4 w-4" />
          <span>{t("portal.assistant.title")}</span>
        </button>
      ) : (
        <div className="w-[90vw] sm:w-96 rounded-2xl border border-slate-700 bg-navy-900 shadow-2xl flex flex-col overflow-hidden max-h-[75vh]">
          <div className="flex items-center justify-between border-b border-slate-800 bg-navy-950 px-4 py-3">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gold-500/15 text-gold-400">
                <Bot className="h-4 w-4" />
              </div>
              <div>
                <div className="text-xs font-bold text-white">{t("portal.assistant.title")}</div>
                <div className="text-[10px] text-emerald-400">EN / العربية • Live Inventory</div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close assistant"
              className="rounded p-1 text-slate-400 hover:bg-navy-800 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-3.5 space-y-3 text-xs min-h-[240px]">
            {messages.length === 0 && (
              <div className="rounded-xl border border-slate-800 bg-navy-950/70 p-3 text-slate-300">
                {lang === "ar"
                  ? "مرحباً! اسألني عن السيارات المتاحة أو الأسعار أو الصيانة أو التحدث مع موظف."
                  : "Marhaba! Ask about available cars, quotes, services, rental documents, or talk to a human."}
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2 leading-relaxed whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-gold-500 text-navy-950 font-medium"
                      : "border border-slate-800 bg-navy-950 text-slate-200"
                  }`}
                >
                  {m.content}
                </div>

                {m.role === "assistant" && Array.isArray(m.car_cards) && m.car_cards.length > 0 && (
                  <div
                    data-testid="assistant-car-cards"
                    className="mt-2 w-full max-w-[92%] space-y-2"
                  >
                    {m.car_cards.map((card) => (
                      <div
                        key={`${m.id}-car-${card.vehicle_id}`}
                        className="rounded-xl border border-slate-700/80 bg-navy-950/95 p-2 flex items-center gap-2.5"
                      >
                        <img
                          src={`${import.meta.env.BASE_URL || "/"}${card.photo_url.replace(/^\//, "")}`}
                          alt={card.title}
                          className="h-12 w-20 shrink-0 rounded-lg object-cover bg-navy-900"
                          loading="lazy"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="text-[11px] font-bold text-white truncate">
                            <bdi dir="ltr">{card.title}</bdi>
                          </div>
                          <div className="text-[10px] text-slate-400 flex flex-wrap items-center gap-1.5">
                            <span>{card.emirate}</span>
                            <span>•</span>
                            <span className="font-mono font-semibold text-gold-400">
                              <bdi dir="ltr">AED {Math.round(card.daily_rate_aed)}/d</bdi>
                            </span>
                            <span>•</span>
                            <span className="font-mono text-slate-300">
                              <bdi dir="ltr">
                                {card.days}d VAT: AED {Math.round(card.quote_total_aed)}
                              </bdi>
                            </span>
                          </div>
                          <div className="mt-1.5 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setOpen(false);
                                navigate(card.view_route);
                              }}
                              className="rounded-md border border-slate-700 bg-navy-900 px-2 py-0.5 text-[10px] font-medium text-slate-200 hover:border-gold-400"
                            >
                              {lang === "ar" ? "عرض" : "View"}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setOpen(false);
                                navigate(card.request_route);
                              }}
                              className="rounded-md bg-gold-500 px-2 py-0.5 text-[10px] font-bold text-navy-950 hover:bg-gold-400"
                            >
                              {lang === "ar" ? "طلب حجز" : "Request"}
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {m.role === "assistant" && m.suggested_actions && m.suggested_actions.length > 0 && (
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {m.suggested_actions.map((act, idx) => (
                      <button
                        key={`${m.id}-act-${idx}`}
                        type="button"
                        onClick={() => {
                          if (act.route) {
                            setOpen(false);
                            navigate(act.route);
                          } else if (act.prompt) {
                            handleSend(act.prompt);
                          }
                        }}
                        className="rounded-full border border-gold-500/35 bg-gold-500/10 px-2.5 py-1 text-[10px] font-medium text-gold-300 hover:bg-gold-500/20"
                      >
                        {act.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}

            {sendMut.isPending && (
              <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-800 bg-navy-950 px-3 py-1.5 text-[11px] text-slate-400">
                <span className="h-1.5 w-1.5 rounded-full bg-gold-400 animate-bounce" />
                <span>{lang === "ar" ? "يكتب المساعد..." : "Typing..."}</span>
              </div>
            )}
            <div ref={endRef} />
          </div>

          <div className="border-t border-slate-800 px-3 py-2 flex flex-wrap gap-1">
            {quickChips.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => handleSend(q)}
                className="rounded-full border border-slate-700 bg-navy-950 px-2 py-0.5 text-[10px] text-slate-300 hover:border-gold-500/50"
              >
                {q}
              </button>
            ))}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend(input);
            }}
            className="border-t border-slate-800 p-2.5 flex items-center gap-2 bg-navy-950"
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder={t("portal.assistant.placeholder")}
              className="flex-1 rounded-lg border border-slate-700 bg-navy-900 px-3 py-1.5 text-xs text-white placeholder-slate-500 focus:border-gold-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => handleSend(lang === "ar" ? "تحدث مع موظف" : "Talk to a human")}
              title={t("portal.assistant.humanBtn")}
              className="rounded-lg border border-slate-700 p-1.5 text-slate-300 hover:border-gold-500/50 hover:text-gold-300"
            >
              <UserCheck className="h-3.5 w-3.5" />
            </button>
            <button
              type="submit"
              aria-label={t("portal.assistant.send")}
              disabled={!input.trim() || sendMut.isPending}
              className="rounded-lg bg-gold-500 px-3 py-1.5 text-xs font-semibold text-navy-950 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
