import React, { useEffect, useRef, useState } from "react";
import { VehicleIllustration } from "../../components/VehicleIllustration";
import type { ShowcaseCarItem } from "./CarShowcaseRow";

interface HeroPhotoTiltStageProps {
  car: ShowcaseCarItem;
  direction: 1 | -1;
  reducedMotion: boolean;
  onSwipeNext: () => void;
  onSwipePrev: () => void;
}

export function HeroPhotoTiltStage({
  car,
  direction,
  reducedMotion,
  onSwipeNext,
  onSwipePrev,
}: HeroPhotoTiltStageProps) {
  const baseUrl = import.meta.env.BASE_URL || "/";
  const candidates = [
    `${baseUrl}cars/hero/${car.slug}.webp`,
    `${baseUrl}cars/${car.slug}.webp`,
  ];
  const [candIdx, setCandIdx] = useState(0);
  const [imgLoaded, setImgLoaded] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [tilt, setTilt] = useState({ rx: 0, ry: 0, px: 0, py: 0 });
  const dragStartRef = useRef<number | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setCandIdx(0);
    setImgLoaded(false);
  }, [car.slug]);

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setImgLoaded(true);
    }
  }, [car.slug, candIdx]);

  useEffect(() => {
    if (reducedMotion || typeof window === "undefined" || !("DeviceOrientationEvent" in window)) {
      return;
    }
    const handleOrientation = (evt: DeviceOrientationEvent) => {
      if (evt.beta === null || evt.gamma === null) return;
      const ry = Math.max(-7, Math.min(7, (evt.gamma || 0) * 0.2));
      const rx = Math.max(-5, Math.min(5, ((evt.beta || 35) - 35) * -0.14));
      setTilt({ rx, ry, px: ry * 2.2, py: rx * -1.8 });
    };
    window.addEventListener("deviceorientation", handleOrientation, { passive: true });
    return () => window.removeEventListener("deviceorientation", handleOrientation);
  }, [reducedMotion]);

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    setIsHovered(true);
    const rect = e.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
    setTilt({
      ry: nx * 8.2,
      rx: -ny * 5.2,
      px: nx * 16,
      py: ny * 10,
    });
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStartRef.current = e.clientX;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartRef.current === null) return;
    const dx = e.clientX - dragStartRef.current;
    dragStartRef.current = null;
    if (dx <= -42) {
      onSwipeNext();
    } else if (dx >= 42) {
      onSwipePrev();
    }
  };

  const handlePointerLeave = () => {
    dragStartRef.current = null;
    setIsHovered(false);
    setTilt({ rx: 0, ry: 0, px: 0, py: 0 });
  };

  const src = candIdx < candidates.length ? candidates[candIdx] : null;
  const slideCls = reducedMotion ? "" : direction >= 0 ? "hero-slide-next" : "hero-slide-prev";

  return (
    <div
      onPointerMove={handlePointerMove}
      onPointerDown={handlePointerDown}
      onPointerUp={handlePointerUp}
      onPointerLeave={handlePointerLeave}
      className="relative flex items-center justify-center min-h-[240px] sm:min-h-[340px] select-none cursor-grab active:cursor-grabbing overflow-hidden rounded-2xl"
      style={{ perspective: "1100px" }}
    >
      {/* Parallax Layer 1: Radial Studio Spotlight Backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 transition-transform duration-300 ease-out"
        style={{
          transform: reducedMotion ? undefined : `translate3d(${-tilt.px * 0.6}px, ${-tilt.py * 0.6}px, 0)`,
          background:
            "radial-gradient(ellipse 72% 62% at 52% 48%, rgba(245, 158, 11, 0.16) 0%, rgba(30, 58, 138, 0.18) 45%, rgba(8, 13, 26, 0) 78%)",
        }}
      />

      {/* Parallax Layer 2: Illuminated Showroom Turntable Ring */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute bottom-6 sm:bottom-8 w-[84%] max-w-[540px] h-16 sm:h-20 rounded-[100%] border border-gold-400/25 transition-transform duration-300 ease-out"
        style={{
          transform: reducedMotion
            ? "rotateX(74deg)"
            : `translate3d(${tilt.px * 0.3}px, 0, 0) rotateX(74deg)`,
          background:
            "radial-gradient(ellipse at center, rgba(245,158,11,0.14) 0%, rgba(15,23,42,0.55) 60%, transparent 100%)",
          boxShadow: "0 0 42px rgba(245, 158, 11, 0.12)",
        }}
      />

      {/* Parallax Layer 3: Active Car Cutout + Sweep + Floor Reflection */}
      <div
        key={car.slug}
        className={`relative z-10 w-full max-w-[560px] px-4 sm:px-6 ${slideCls}`}
        style={{
          transform: reducedMotion
            ? undefined
            : `rotateX(${tilt.rx}deg) rotateY(${tilt.ry}deg) translate3d(${tilt.px * 0.5}px, ${tilt.py * 0.4}px, 0) scale(${isHovered ? 1.02 : 1})`,
          transition: "transform 200ms cubic-bezier(0.22, 1, 0.36, 1)",
          transformStyle: "preserve-3d",
        }}
      >
        <div className={reducedMotion ? "relative" : "relative hero-float-stage"}>
          {src ? (
            <>
              <img
                ref={imgRef}
                src={src}
                width={1400}
                height={760}
                decoding="async"
                alt={`${car.year} ${car.make} ${car.model}`}
                onLoad={() => setImgLoaded(true)}
                onError={() => {
                  setImgLoaded(false);
                  setCandIdx((p) => p + 1);
                }}
                draggable={false}
                className={`relative z-10 w-full h-auto max-h-[260px] sm:max-h-[320px] object-contain drop-shadow-[0_26px_34px_rgba(2,6,23,0.9)] transition-opacity duration-300 ${
                  imgLoaded ? "opacity-100" : "opacity-0"
                }`}
              />
              {/* Soft floor reflection (mirrored faded cutout beneath chassis) */}
              {imgLoaded && (
                <img
                  src={src}
                  width={1400}
                  height={760}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  className="pointer-events-none select-none w-full h-14 sm:h-16 object-contain opacity-25 blur-[2px] -mt-5"
                  style={{
                    transform: "scaleY(-0.44)",
                    maskImage: "linear-gradient(to bottom, rgba(0,0,0,0.7), transparent 88%)",
                    WebkitMaskImage: "linear-gradient(to bottom, rgba(0,0,0,0.7), transparent 88%)",
                  }}
                />
              )}
            </>
          ) : (
            <VehicleIllustration
              category={car.category}
              colour={car.colour}
              plateNumber={car.plate_number}
              model={car.model}
              slug={car.slug}
              className="mx-auto max-w-md"
            />
          )}

          {/* Soft volumetric specular light sweep across paint */}
          {!reducedMotion && imgLoaded && (
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden z-20 rounded-xl"
            >
              <div
                className="hero-light-sweep absolute inset-y-0 w-1/3"
                style={{
                  background:
                    "linear-gradient(90deg, transparent 0%, rgba(255,255,255,0.12) 48%, rgba(245,158,11,0.10) 54%, transparent 100%)",
                }}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
