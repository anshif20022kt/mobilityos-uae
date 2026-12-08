import React, { useEffect, useRef, useState } from "react";

export type CanonicalCategory = "suv" | "sedan" | "pickup" | "van" | "hatchback" | "luxury" | "ev";

interface VehicleIllustrationProps {
  category?: string;
  colour?: string | null;
  plateNumber?: string;
  model?: string;
  slug?: string;
  className?: string;
}

export function slugifyCarModel(model: string): string {
  return model
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const COLOUR_PALETTE: Array<[string, string, string]> = [
  ["pearl white", "#f1f5f9", "#cbd5e1"],
  ["white", "#f8fafc", "#cbd5e1"],
  ["obsidian black", "#1e293b", "#0f172a"],
  ["black", "#1e293b", "#0f172a"],
  ["midnight blue", "#1e3a8a", "#172554"],
  ["blue", "#2563eb", "#1d4ed8"],
  ["silver", "#cbd5e1", "#64748b"],
  ["metallic", "#cbd5e1", "#64748b"],
  ["desert sand", "#d6b88d", "#a88b60"],
  ["sand", "#d6b88d", "#a88b60"],
  ["gold", "#d4af37", "#9a7b21"],
  ["crimson", "#b91c1c", "#7f1d1d"],
  ["red", "#dc2626", "#991b1b"],
  ["slate", "#475569", "#334155"],
  ["grey", "#64748b", "#475569"],
  ["gray", "#64748b", "#475569"],
];

function resolvePaint(colour?: string | null): { body: string; shade: string } {
  const low = (colour || "").toLowerCase();
  for (const [needle, body, shade] of COLOUR_PALETTE) {
    if (low.includes(needle)) {
      return { body, shade };
    }
  }
  return { body: "#94a3b8", shade: "#475569" };
}

function resolveCanonical(category?: string): CanonicalCategory {
  const low = (category || "").toLowerCase();
  if (low === "ev" || low.includes("electric")) return "ev";
  if (low.includes("luxury")) return "luxury";
  if (low.includes("pickup") || low.includes("4x4 utility")) return "pickup";
  if (low.includes("van")) return "van";
  if (low.includes("hatchback")) return "hatchback";
  if (low.includes("suv")) return "suv";
  return "sedan";
}

export const VehicleIllustration: React.FC<VehicleIllustrationProps> = ({
  category,
  colour,
  plateNumber,
  model,
  slug,
  className = "",
}) => {
  const cat = resolveCanonical(category);
  const paint = resolvePaint(colour);
  const emiratePrefix = plateNumber ? plateNumber.split("-")[0] : "UAE";
  const resolvedSlug = slug || (model ? slugifyCarModel(model) : "");
  const baseUrl = import.meta.env.BASE_URL || "/";
  const candidates = resolvedSlug
    ? [`${baseUrl}cars/${resolvedSlug}.webp`, `${baseUrl}cars/${resolvedSlug}.jpg`]
    : [];
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [photoLoaded, setPhotoLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setCandidateIdx(0);
    setPhotoLoaded(false);
  }, [resolvedSlug]);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setPhotoLoaded(true);
    }
  }, [candidateIdx, resolvedSlug]);

  const photoSrc = candidateIdx < candidates.length ? candidates[candidateIdx] : null;

  return (
    <div className={`relative overflow-hidden rounded-xl border border-slate-800 bg-gradient-to-br from-navy-950 via-navy-900 to-slate-900 p-3 ${className}`}>
      <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1">
        <span className="uppercase tracking-wider font-semibold text-gold-400/90">{cat.toUpperCase()}</span>
        {plateNumber && (
          <bdi
            dir="ltr"
            className="inline-flex items-center gap-1 rounded border border-slate-700 bg-white/95 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-900"
          >
            <span className="text-[8px] font-extrabold text-rose-700">{emiratePrefix}</span>
            <span>{plateNumber}</span>
          </bdi>
        )}
      </div>

      <div className="relative h-28 w-full overflow-hidden rounded-lg bg-[#080d1a]">
        {photoSrc && (
          <img
            ref={imgRef}
            src={photoSrc}
            width={800}
            height={480}
            alt={model ? `${model} vehicle photo` : `${cat} vehicle photo`}
            loading="lazy"
            decoding="async"
            onLoad={() => setPhotoLoaded(true)}
            onError={() => {
              setPhotoLoaded(false);
              setCandidateIdx((prev) => prev + 1);
            }}
            className={`absolute inset-0 h-28 w-full rounded-lg object-contain transition-opacity duration-200 ${
              photoLoaded ? "opacity-100" : "opacity-0 pointer-events-none"
            }`}
          />
        )}
        {photoSrc && !photoLoaded && (
          <div
            aria-hidden="true"
            className="absolute inset-0 rounded-lg bg-gradient-to-br from-navy-900 via-slate-900 to-navy-950 animate-pulse"
          />
        )}

      <svg
        viewBox="0 0 260 105"
        role="img"
        aria-label={`${category ?? "vehicle"} illustration`}
        className={`w-full h-28 drop-shadow-[0_8px_10px_rgba(0,0,0,0.5)] transition-opacity duration-200 ${
          photoLoaded ? "opacity-0 pointer-events-none" : photoSrc ? "opacity-10 pointer-events-none" : "opacity-100"
        }`}
      >
        <defs>
          <linearGradient id={`body-${cat}-${paint.body.replace("#", "")}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={paint.body} />
            <stop offset="100%" stopColor={paint.shade} />
          </linearGradient>
        </defs>

        {/* Ground shadow */}
        <ellipse cx="130" cy="89" rx="98" ry="7" fill="#020617" opacity="0.7" />

        {cat === "suv" || cat === "luxury" ? (
          <>
            <path
              d="M28 67 L32 48 L64 44 L86 24 L184 24 L212 43 L232 49 L236 67 Z"
              fill={`url(#body-${cat}-${paint.body.replace("#", "")})`}
              stroke="#e2e8f0"
              strokeWidth="1.2"
              strokeOpacity="0.35"
            />
            <path d="M90 29 L136 29 L136 45 L72 45 Z" fill="#0f172a" opacity="0.82" />
            <path d="M142 29 L179 29 L201 45 L142 45 Z" fill="#0f172a" opacity="0.82" />
            {cat === "luxury" && (
              <path d="M58 55 L208 55" stroke="#eab308" strokeWidth="1.6" strokeOpacity="0.8" />
            )}
            <rect x="225" y="51" width="9" height="5" rx="2" fill="#fef08a" />
            <rect x="30" y="51" width="7" height="5" rx="1.5" fill="#ef4444" />
          </>
        ) : cat === "pickup" ? (
          <>
            <path
              d="M24 67 L24 46 L104 46 L112 24 L172 24 L196 44 L234 49 L236 67 Z"
              fill={`url(#body-${cat}-${paint.body.replace("#", "")})`}
              stroke="#e2e8f0"
              strokeWidth="1.2"
              strokeOpacity="0.35"
            />
            <rect x="26" y="42" width="74" height="5" rx="1.5" fill="#334155" />
            <path d="M117 29 L168 29 L186 45 L117 45 Z" fill="#0f172a" opacity="0.82" />
            <rect x="225" y="51" width="9" height="5" rx="2" fill="#fef08a" />
            <rect x="25" y="51" width="6" height="6" rx="1" fill="#ef4444" />
          </>
        ) : cat === "van" ? (
          <>
            <path
              d="M28 68 L30 27 Q32 22 39 22 L196 22 Q208 22 218 42 L233 50 L234 68 Z"
              fill={`url(#body-${cat}-${paint.body.replace("#", "")})`}
              stroke="#e2e8f0"
              strokeWidth="1.2"
              strokeOpacity="0.35"
            />
            <rect x="44" y="28" width="42" height="17" rx="2" fill="#0f172a" opacity="0.8" />
            <rect x="92" y="28" width="46" height="17" rx="2" fill="#0f172a" opacity="0.8" />
            <path d="M144 28 L194 28 L210 45 L144 45 Z" fill="#0f172a" opacity="0.85" />
            <rect x="225" y="53" width="8" height="5" rx="2" fill="#fef08a" />
            <rect x="29" y="52" width="6" height="6" rx="1" fill="#ef4444" />
          </>
        ) : cat === "hatchback" ? (
          <>
            <path
              d="M38 68 L44 46 L68 29 L154 27 L192 46 L226 51 L228 68 Z"
              fill={`url(#body-${cat}-${paint.body.replace("#", "")})`}
              stroke="#e2e8f0"
              strokeWidth="1.2"
              strokeOpacity="0.35"
            />
            <path d="M72 33 L115 32 L115 47 L56 47 Z" fill="#0f172a" opacity="0.82" />
            <path d="M121 32 L152 32 L180 47 L121 47 Z" fill="#0f172a" opacity="0.82" />
            <rect x="218" y="53" width="8" height="4.5" rx="2" fill="#fef08a" />
            <rect x="40" y="51" width="6" height="5" rx="1.5" fill="#ef4444" />
          </>
        ) : (
          /* sedan & ev */
          <>
            <path
              d="M28 68 L34 50 L62 45 L94 26 L166 26 L200 45 L230 50 L234 68 Z"
              fill={`url(#body-${cat}-${paint.body.replace("#", "")})`}
              stroke={cat === "ev" ? "#34d399" : "#e2e8f0"}
              strokeWidth="1.2"
              strokeOpacity={cat === "ev" ? "0.65" : "0.35"}
            />
            <path d="M97 31 L131 31 L131 46 L73 46 Z" fill="#0f172a" opacity="0.85" />
            <path d="M137 31 L164 31 L188 46 L137 46 Z" fill="#0f172a" opacity="0.85" />
            {cat === "ev" && (
              <path d="M127 52 L133 52 L130 58 L136 58 L128 66 L130 60 L125 60 Z" fill="#34d399" />
            )}
            <rect x="223" y="52" width="9" height="4.5" rx="2" fill={cat === "ev" ? "#6ee7b7" : "#fef08a"} />
            <rect x="30" y="52" width="7" height="4.5" rx="1.5" fill="#ef4444" />
          </>
        )}

        {/* Wheels */}
        {[72, 190].map((cx) => (
          <g key={cx}>
            <circle cx={cx} cy="71" r="15" fill="#0f172a" stroke="#475569" strokeWidth="2.5" />
            <circle cx={cx} cy="71" r="8" fill="#cbd5e1" />
            <circle cx={cx} cy="71" r="3.5" fill="#1e293b" />
          </g>
        ))}
      </svg>
      </div>
    </div>
  );
};
