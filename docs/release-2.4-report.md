# MOBILITYOS UAE — Release 2.4 Final Report

**Branch:** `release-2.4-visuals`  
**Owner:** Muhammed Anshif KT  
**Scope:** Studio-quality vehicle imagery overhaul across all 26 seeded models, interactive opening hero showcase (3D & photo-tilt Quality Gate), unified category mapping (`Economy`, `SUV`, `Luxury`, `Vans & Pickups`), Customer Portal search/typeahead/rate cards, accessibility `100/100` fixes, performance optimization, and full automated verification.

---

## 1. Decisions Made Without Owner Interruption

1. **Image Audit, Licensing & Plate Neutralization**:
   - Contact sheet [`docs/screenshots/car-images-before.png`](screenshots/car-images-before.png) confirmed all 26 prior photos failed studio criteria (BMW German `POLIZEI` wagon, HiAce Shanghai ambulance, Hilux UK fire engine, Mercedes `C 180` tail-light close-up, legacy generations, duplicated Tucson photos, auto-show/street clutter, and legible foreign plates).
   - **23 models** were replaced with crisp `>= 3,392 px` wide front three-quarter Wikimedia Commons exteriors (`2` `CC0`, `21` `CC BY-SA 4.0`).
   - **3 models** lacking clean unobstructed Wikimedia Commons shots (`carnival-hi-limo-8-seat`, `outlander-fleet-7-seat`, `patrol-safari-commercial`) were generated in a clean neutral studio prompt with zero brand logos, text, readable plates, or people, and labeled **`"AI-generated illustration"`** in [`frontend/public/cars/CREDITS.md`](../frontend/public/cars/CREDITS.md), [`carPhotoCredits.json`](../frontend/src/data/carPhotoCredits.json), and the Photo Credits modal.
   - All **26** images were background-removed offline via `rembg` (`isnet-general-use`), soft ground-shadowed, plate-neutralized where foreign plates were visible, and exported by [`scripts/build_car_images.py`](../scripts/build_car_images.py) into `800x480` dark-studio cards (`27.2–53.1 KB`, limit `< 150 KB`) and `~1400 px` transparent hero cutouts (`102.9–285.9 KB`, limit `< 300 KB`). Zero models rely on SVG fallback (SVG remains final fallback only if assets fail to load).

2. **3D Stage vs Photo-Tilt Quality Gate Decision**:
   - Both implementations are kept behind [`DEFAULT_HERO_VISUAL_MODE`](../frontend/src/features/public/LandingHeroShowcase.tsx) (`?hero=photo` vs `?hero=3d`).
   - [`HeroThreeStage.tsx`](../frontend/src/features/public/HeroThreeStage.tsx) uses `three` (MIT License) + `RoomEnvironment` procedural PBR geometry in an isolated lazy chunk (`568.19 kB` raw / `144.23 kB` gzip) with zero external runtime requests.
   - Reviewing 12 Playwright screenshots (`1440x900` & `390x844` across Luxury, SUV, Economy) showed that procedural 3D meshes look visibly minimalist/low-poly compared to [`HeroPhotoTiltStage.tsx`](../frontend/src/features/public/HeroPhotoTiltStage.tsx) rendering the 1400 px studio photography cutouts with GPU pointer/gyroscope 3D perspective tilt, multi-layer turntable depth parallax, specular light sweep, and mirrored floor reflection.
   - **Shipped Decision**: `DEFAULT_HERO_VISUAL_MODE = "photo_tilt"` ships by default; `HeroThreeStage` stays cleanly code-split behind `?hero=3d`, automatically falling back to `HeroPhotoTiltStage` if WebGL is unavailable, `prefers-reduced-motion: reduce`, or `saveData` is enabled.

3. **Shared Fleet Categories (`vehicleCategories.ts` & `availability.py`)**:
   - Implemented disjoint primary buckets across all 26 vehicles: `Luxury` (`6`: LX 600, Patrol Platinum V8, E300 AMG, BMW 530i M Sport, Model 3 Long Range, Model 3 Performance), `SUV` (`10`: Land Cruiser 300 VXR, Patrol Titanium, Patrol Safari Commercial, Land Cruiser Prado, Pajero GLS 3.5, Outlander Fleet 7-Seat, Tucson Smart Hybrid, Sportage LX Fleet, Tucson GLS, Corolla Cross Hybrid), `Economy` (`5`: Sonata Hybrid Limited, Sonata Hybrid, MG ZS Trophy, Sunny SV, Sunny Classic), and `Vans & Pickups` (`5`: Carnival Hi-Limo 8-Seat, F-150 XLT 4x4, Hilux 4x4 Double Cab, Hiace Passenger Van 12-Seat, HiAce Commercial).
   - In 3-tab Landing Hero mode (`Economy | SUV | Luxury`, default `Luxury`), `SUV` also includes pickups (`12` total) matching the specification.

---

## 2. Summary of Completed Parts & Checkpoints (`release-2.4-visuals`)

| Checkpoint | Summary |
| --- | --- |
| **Part 1 (`6a1e044`)** | Audited all 26 models (`car-images-before.png`), built reproducible `scripts/build_car_images.py` + `scripts/README.md` + `scripts/car_sources.json`, exported `26` dark-studio WebP cards + `26` 1400 px transparent hero cutouts, updated `CREDITS.md`, `carPhotoCredits.json`, and Photo Credits modal (`car-images-after.png`). |
| **Part 2 (`641bb3c`)** | Built `vehicleCategories.ts`, updated `landingCars.json` (26 seeded vehicles + weekly/monthly rates), created `HeroPhotoTiltStage.tsx`, lazy `HeroThreeStage.tsx`, and `LandingHeroShowcase.tsx` (swipe buttons/touch/drag/keyboard, dots, Luxury/SUV/Economy tabs, validated Start/Return date Search strip -> Customer Login -> Portal Cars), fixed mobile header truncation. |
| **Part 3 (`9265e31`)** | Extended backend `matches_category_filter` & Portal Assistant `"show me luxury cars"` deep-link routing (`availability.py`, `assistant.py`), built `PortalCarsSearchPanel.tsx` (sticky search, debounced input, grouped typeahead, keyboard nav, highlighted matches, last-5 `localStorage` recents, live result count), upgraded `PortalCarsPage.tsx` with 5 category tabs + counts, daily/weekly/monthly rate cards, verified fact tick-lists, genuine seasonal offer ribbons, `"View details"` / `"Send enquiry"` buttons, skeletons & helpful empty state. |
| **Part 4 (`134ee02`)** | Wired `800x480` lazy studio imagery + shared `vehicleCategories.ts` class tabs & badges into `VehicleIllustration.tsx`, Admin `AvailableCarsTab.tsx`, `FleetPage.tsx`, `CarDetailDrawer.tsx`, and `PortalHomePage.tsx` recommendations. |
| **Part 5 (`0898165`)** | Audited mobile Lighthouse & WCAG contrast; upgraded muted link text (`text-slate-300`), added `role="region"` to `ToastContext.tsx`, expanded carousel dot touch targets (`>= 24x24px`), aligned `LanguageToggleButton` accessible name (`EN / العربية — Switch interface...`), and added `width`/`height`/`decoding="async"` on images. |
| **Part 6** | Added `backend/tests/test_release_24.py`, `frontend/src/features/__tests__/Release24Features.test.tsx`, and `frontend/e2e/release-24.e2e.ts`; updated `README.md` and `docs/release-2.4-report.md`; verified all suites cleanly. |

---

## 3. Image Sources & Licenses Summary (26 Seeded Models)

Full per-file attribution table lives in [`frontend/public/cars/CREDITS.md`](../frontend/public/cars/CREDITS.md) and [`frontend/src/data/carPhotoCredits.json`](../frontend/src/data/carPhotoCredits.json).
- **Wikimedia Commons `CC0` (`2` models)**: `land-cruiser-300-vxr` (TTTNIS), `sunny-classic` (Cutlass).
- **Wikimedia Commons `CC BY-SA 4.0` (`21` models)**: `530i-m-sport` (Alexander-93), `corolla-cross-hybrid` (Alexander Migl), `e300-amg` (Alexander-93), `f-150-xlt-4x4` (RL GNZLZ), `hiace-commercial` (Dinkun Chen), `hiace-passenger-van-12-seat` (LuvsMG481), `hilux-4x4-double-cab` (MarcelX42), `land-cruiser-prado` (Dinkun Chen), `lx-600` (Dinkun Chen), `model-3-long-range` (Chanokchon), `model-3-performance` (Ethan Llamas), `pajero-gls-3-5` (Dinkun Chen), `patrol-platinum-v8` (Captainmorlypogi1959), `patrol-titanium` (Dinkun Chen), `sonata-hybrid` (Elise240SX), `sonata-hybrid-limited` (MercurySable99), `sportage-lx-fleet` (Alexander Migl), `sunny-sv` (BuickRiviera99), `tucson-gls` (Alexander-93), `tucson-smart-hybrid` (Damian B Oh), `zs-trophy` (Ethan Llamas). All carry explicit `modified: background removed` (and `plate neutralized` where applicable) notes.
- **`AI-generated illustration` (`3` models)**: `carnival-hi-limo-8-seat`, `outlander-fleet-7-seat`, `patrol-safari-commercial`.
- **3D Engine Asset License**: `three` (`0.17x`, MIT License) procedural geometry + `RoomEnvironment` only — zero external runtime asset downloads or third-party HDRIs.

---

## 4. Bundle Sizes, Mobile Lighthouse & Verification Results

### Vite Production Bundle Sizes
- Baseline (end of Part 1 before Part 2): `index` `106.92 kB` gzip + `LandingPage` `6.32 kB` gzip = **`113.24 kB` gzip**.
- Release 2.4 Final Build: `index` `108.23 kB` gzip (`335.86 kB` raw) + `LandingPage` `10.59 kB` gzip (`41.89 kB` raw) = **`118.82 kB` gzip** (**`+5.58 kB` gzip initial landing growth**, well inside the `<= +40 kB` gzip target).
- Lazy 3D Stage (`HeroThreeStage` chunk): `568.19 kB` raw (`144.23 kB` gzip) — never loaded by default unless `?hero=3d` is active.
- Largest static file in `frontend/dist/`: `HeroThreeStage-*.js` (`568 KB` raw) and hero WebPs (`<= 285.9 KB`) — all well under Cloudflare's 25 MiB static asset limit.

### Mobile Lighthouse (`http://127.0.0.1:4179/` on `vite preview`)
- **Performance**: **`85 / 100`** (`FCP: 2.3 s`, `LCP: 3.6 s`, `TBT: 140 ms`, `CLS: 0`, `Speed Index: 3.7 s`)
- **Accessibility**: **`100 / 100`** (`0` failing accessibility audits)

### Automated Test & Security Verification
- **Backend Lint (`backend/.venv/bin/ruff check backend/app backend/tests`)**: `All checks passed!` (`0` errors)
- **Backend Suite (`backend/.venv/bin/pytest -c backend/pyproject.toml backend`)**: **`54 passed`** (`0` failed, `0` skipped, 4 library deprecation warnings in `29.29s`), including `test_release_24.py`
- **Frontend Production Build (`npm --prefix frontend run build`)**: Clean `tsc -b && vite build`
- **Frontend Unit Tests (`npm --prefix frontend test -- --run`)**: **`13 passed (13)` files, `35 passed (35)` tests** (`0` failed, `0` skipped), including `Release24Features.test.tsx`
- **Playwright E2E (`npm --prefix frontend run e2e`)**: **`6 passed`** (`44.0s`) against rebuilt Docker Compose stack (5 Admin role sweeps across 15 modules + Release 2.4 Landing Hero / Studio Imagery / Portal Rent-a-Car typeahead flow across `1440x900` and `390x844`)
- **Security & RBAC Audit Matrix (`audit_suite.py`)**: **`252 / 252 passed`** (`0` failed across `TEST1_RBAC: 152`, `TEST2_COMPANY: 26`, `TEST3_BRANCH: 36`, `TEST4_SECURITY: 13`, `TEST5_PORTAL_R22: 10`, `TEST6_RELEASE_23: 15`)

---

## 5. Remaining Risks & Notes

1. **Seasonal Offer Ribbon Scope**: Offer ribbons on Rent-a-Car cards display exclusively when the seeded `WEEKLY-6FOR7` condition matches (`SUV` class or `7+` day rental), avoiding fabricated discounts on unrelated vehicles.
2. **Optional 3D glTF Models**: Should verified free-licensed high-detail OEM `.glb` car models be supplied later under `frontend/public/models/` (`CREDITS.md` + `<= 2.5 MB` Compressed), `HeroThreeStage.tsx` can load them dynamically behind the `?hero=3d` / `DEFAULT_HERO_VISUAL_MODE` flag with zero layout changes.
3. **No Push or Deploy Executed**: All changes remain committed locally on branch `release-2.4-visuals` with zero remote pushes, `main` edits, secret edits, or live deployments.
