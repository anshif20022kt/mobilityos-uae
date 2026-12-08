import React, { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useLanguage } from "../../app/LanguageContext";
import { VehicleIllustration } from "../../components/VehicleIllustration";

export interface ShowcaseCarItem {
  id: string;
  slug: string;
  plate_number: string;
  make: string;
  model: string;
  year: number;
  category: string;
  daily_rate_aed: number;
  weekly_rate_aed?: number;
  monthly_rate_aed?: number;
  mileage_limit_km_per_day?: number;
  colour: string;
  seats: number;
  fuel_type: string;
  branch_code: string;
  emirate: string;
  available?: boolean;
}

interface CarShowcaseRowProps {
  rowKey: string;
  title: string;
  subtitle: string;
  cars: ShowcaseCarItem[];
  cardSize: "compact" | "medium" | "large";
  driftSpeed?: number;
  onSelectCar: (carId: string) => void;
}

const SIZE_CLASSES: Record<CarShowcaseRowProps["cardSize"], string> = {
  compact: "w-56 sm:w-60",
  medium: "w-64 sm:w-72",
  large: "w-72 sm:w-80",
};

export function CarShowcaseRow({
  rowKey,
  title,
  subtitle,
  cars,
  cardSize,
  driftSpeed = 0.45,
  onSelectCar,
}: CarShowcaseRowProps) {
  const { t, isRtl } = useLanguage();
  const trackRef = useRef<HTMLDivElement | null>(null);
  const [hovered, setHovered] = useState(false);
  const [userInteracted, setUserInteracted] = useState(false);
  const dragStateRef = useRef<{ active: boolean; startX: number; scrollLeft: number; moved: boolean }>({
    active: false,
    startX: 0,
    scrollLeft: 0,
    moved: false,
  });

  useEffect(() => {
    if (typeof window === "undefined") return;
    const reduced =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced || hovered || userInteracted || cars.length <= 1) return;

    let rafId = 0;
    let dir = 1;
    let accum = 0;
    const step = () => {
      const el = trackRef.current;
      if (el && el.scrollWidth > el.clientWidth + 4) {
        accum += driftSpeed * dir;
        if (Math.abs(accum) >= 1) {
          const delta = Math.trunc(accum);
          accum -= delta;
          el.scrollLeft += delta;
          if (el.scrollLeft + el.clientWidth >= el.scrollWidth - 2) {
            dir = -1;
          } else if (el.scrollLeft <= 1) {
            dir = 1;
          }
        }
      }
      rafId = window.requestAnimationFrame(step);
    };
    rafId = window.requestAnimationFrame(step);
    return () => window.cancelAnimationFrame(rafId);
  }, [hovered, userInteracted, cars.length, driftSpeed]);

  const scrollByAmount = (direction: -1 | 1) => {
    setUserInteracted(true);
    const el = trackRef.current;
    if (!el) return;
    const step = cardSize === "large" ? 320 : cardSize === "medium" ? 280 : 240;
    if (typeof el.scrollBy === "function") {
      el.scrollBy({ left: direction * step, behavior: "smooth" });
    } else {
      el.scrollLeft += direction * step;
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") {
      e.preventDefault();
      scrollByAmount(1);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      scrollByAmount(-1);
    }
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = trackRef.current;
    if (!el) return;
    dragStateRef.current = {
      active: true,
      startX: e.clientX,
      scrollLeft: el.scrollLeft,
      moved: false,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = dragStateRef.current;
    const el = trackRef.current;
    if (!st.active || !el) return;
    const dx = e.clientX - st.startX;
    if (Math.abs(dx) > 6) {
      st.moved = true;
      setUserInteracted(true);
    }
    el.scrollLeft = st.scrollLeft - dx;
  };

  const handlePointerUp = () => {
    window.setTimeout(() => {
      dragStateRef.current.active = false;
      dragStateRef.current.moved = false;
    }, 0);
  };

  return (
    <section
      aria-label={title}
      data-testid={`landing-row-${rowKey}`}
      className="space-y-2.5"
    >
      <div className="flex items-end justify-between gap-3">
        <div>
          <h2 className="text-sm sm:text-base font-bold text-white">{title}</h2>
          <p className="text-[11px] sm:text-xs text-slate-400">{subtitle}</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0" dir="ltr">
          <button
            type="button"
            onClick={() => scrollByAmount(-1)}
            aria-label={`${title}: ${t("landing.scrollLeft")}`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-navy-900/90 text-slate-200 hover:border-gold-500/60 hover:text-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-500"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <button
            type="button"
            onClick={() => scrollByAmount(1)}
            aria-label={`${title}: ${t("landing.scrollRight")}`}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700 bg-navy-900/90 text-slate-200 hover:border-gold-500/60 hover:text-gold-400 focus:outline-none focus:ring-2 focus:ring-gold-500"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        ref={trackRef}
        dir="ltr"
        tabIndex={0}
        role="region"
        aria-label={`${title} carousel`}
        onKeyDown={handleKeyDown}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        onFocus={() => setHovered(true)}
        onBlur={() => setHovered(false)}
        onTouchStart={() => setUserInteracted(true)}
        onWheel={() => setUserInteracted(true)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className="flex gap-3.5 overflow-x-auto snap-x snap-mandatory scroll-smooth no-scrollbar pb-2 cursor-grab active:cursor-grabbing focus:outline-none focus:ring-1 focus:ring-gold-500/40 rounded-xl"
      >
        {cars.map((car) => (
          <button
            key={`${rowKey}-${car.id}`}
            type="button"
            onClick={() => {
              if (dragStateRef.current.moved) return;
              onSelectCar(car.id);
            }}
            dir={isRtl ? "rtl" : "ltr"}
            className={`${SIZE_CLASSES[cardSize]} snap-start shrink-0 text-start rounded-2xl border border-slate-800/90 bg-navy-900/90 p-3.5 hover:border-gold-500/60 focus:outline-none focus:ring-2 focus:ring-gold-500/70 transition-colors shadow-lg`}
          >
            <VehicleIllustration
              category={car.category}
              colour={car.colour}
              plateNumber={car.plate_number}
              model={car.model}
              slug={car.slug}
            />
            <div className="mt-3 flex items-start justify-between gap-2">
              <div className="min-w-0">
                <div className="truncate text-sm font-bold text-white">
                  <bdi dir="ltr">
                    {car.year} {car.make} {car.model}
                  </bdi>
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400">
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    {t("landing.availableChip")}
                  </span>
                  <span>•</span>
                  <span>{car.emirate}</span>
                </div>
              </div>
              <div className="shrink-0 rounded-lg border border-gold-500/30 bg-gold-500/10 px-2 py-1 text-end">
                <div className="font-mono text-xs font-bold text-gold-400">
                  <bdi dir="ltr">{t("landing.perDay", { rate: car.daily_rate_aed })}</bdi>
                </div>
              </div>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
