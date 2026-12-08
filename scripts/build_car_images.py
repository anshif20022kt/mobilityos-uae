#!/usr/bin/env python3
"""Build consistent dark-studio WebP card & transparent hero cutouts for MOBILITYOS UAE.

Usage:
  scripts/.venv/bin/python scripts/build_car_images.py
  scripts/.venv/bin/python scripts/build_car_images.py --model 530i-m-sport
  scripts/.venv/bin/python scripts/build_car_images.py --skip-download
"""

from __future__ import annotations

import argparse
import json
import time
from pathlib import Path

import numpy as np
import requests
from PIL import Image, ImageDraw, ImageFilter
from rembg import new_session, remove
from requests.adapters import HTTPAdapter
from scipy import ndimage
from urllib3.util.retry import Retry

try:
    import cv2
except ImportError:  # pragma: no cover
    cv2 = None

ROOT = Path(__file__).resolve().parents[1]
MANIFEST_PATH = ROOT / "scripts" / "car_sources.json"
CACHE_DIR = ROOT / "scripts" / ".cache_raw"
CARD_DIR = ROOT / "frontend" / "public" / "cars"
HERO_DIR = CARD_DIR / "hero"
CREDITS_MD_PATH = CARD_DIR / "CREDITS.md"
CREDITS_JSON_PATH = ROOT / "frontend" / "src" / "data" / "carPhotoCredits.json"

STUDIO_CARD_W = 800
STUDIO_CARD_H = 480
HERO_MAX_W = 1400
CARD_MAX_KB = 148
HERO_MAX_KB = 295


def create_studio_background(width: int = STUDIO_CARD_W, height: int = STUDIO_CARD_H) -> Image.Image:
    """Create a dark studio gradient with subtle overhead spotlight and floor horizon sheen."""
    yy, xx = np.mgrid[0:height, 0:width].astype(np.float32)
    nx = (xx / width - 0.5) * 2.0
    ny = (yy / height - 0.56) * 2.0

    # Deep navy base (#070b15 -> #111b30) + soft radial studio spotlight on floor/center
    dist = np.sqrt((nx * 0.85) ** 2 + (ny * 1.15) ** 2)
    glow = np.exp(-(dist**2) * 1.45)

    # Subtle floor horizon sweep around y = 66%..95%
    floor_mask = np.clip((yy / height - 0.62) / 0.35, 0.0, 1.0)
    floor_spot = np.exp(-((nx * 0.9) ** 2) * 1.8) * floor_mask * 0.35

    r = np.clip(7.0 + glow * 22.0 + floor_spot * 28.0, 0, 255)
    g = np.clip(11.0 + glow * 32.0 + floor_spot * 34.0, 0, 255)
    b = np.clip(22.0 + glow * 54.0 + floor_spot * 46.0, 0, 255)
    rgb = np.stack([r, g, b], axis=-1).astype(np.uint8)
    bg = Image.fromarray(rgb, mode="RGB").convert("RGBA")

    # Faint warm gold/platinum horizon line behind the wheels
    overlay = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    horizon_y = int(height * 0.68)
    for x in range(int(width * 0.08), int(width * 0.92), 4):
        alpha = int(30 * np.exp(-(((x / width - 0.5) * 2.3) ** 2)))
        draw.line([(x, horizon_y), (x + 4, horizon_y)], fill=(196, 168, 96, alpha), width=1)
    overlay = overlay.filter(ImageFilter.GaussianBlur(radius=1.2))
    return Image.alpha_composite(bg, overlay)


def clean_foreground_mask(rgba: Image.Image) -> Image.Image:
    """Keep primary vehicle connected region and trim stray background specs."""
    arr = np.array(rgba)
    alpha = arr[:, :, 3]
    binary = alpha > 24
    labeled, n_comp = ndimage.label(binary)
    if n_comp > 1:
        sizes = ndimage.sum(binary, labeled, range(1, n_comp + 1))
        main_label = int(np.argmax(sizes)) + 1
        main_area = float(sizes[main_label - 1])
        keep = labeled == main_label
        # Also keep only compact secondary blobs > 2% of main area (e.g. slight mirror gap)
        for lbl_idx, sz in enumerate(sizes, start=1):
            if sz >= main_area * 0.025:
                keep |= labeled == lbl_idx
        alpha = np.where(keep, alpha, 0).astype(np.uint8)

    # Feather extreme 1px rim slightly for smooth anti-aliased blending onto dark studio
    alpha_img = Image.fromarray(alpha, mode="L").filter(ImageFilter.GaussianBlur(radius=0.5))
    arr[:, :, 3] = np.minimum(arr[:, :, 3], np.array(alpha_img))
    return Image.fromarray(arr, mode="RGBA")


def tight_crop_cutout(rgba: Image.Image) -> Image.Image:
    """Crop RGBA tightly around non-transparent pixels with balanced 2% margin."""
    arr = np.array(rgba)
    ys, xs = np.where(arr[:, :, 3] > 20)
    if len(xs) == 0 or len(ys) == 0:
        return rgba
    x0, x1 = int(xs.min()), int(xs.max()) + 1
    y0, y1 = int(ys.min()), int(ys.max()) + 1
    pad_x = max(4, int((x1 - x0) * 0.02))
    pad_y = max(4, int((y1 - y0) * 0.02))
    return rgba.crop(
        (
            max(0, x0 - pad_x),
            max(0, y0 - pad_y),
            min(rgba.width, x1 + pad_x),
            min(rgba.height, y1 + pad_y),
        )
    )


def apply_erase_polys(rgba: Image.Image, hero_erase_polys: list[list[list[float]]] | None = None) -> Image.Image:
    """Erase small unwanted edge background fragments using normalized hero coordinates."""
    if not hero_erase_polys:
        return rgba
    out = rgba.copy()
    alpha = out.getchannel("A")
    draw = ImageDraw.Draw(alpha)
    for poly in hero_erase_polys:
        if len(poly) < 3:
            continue
        pts = [
            (
                int(((hx - 0.08 / 1.16) / (1.0 / 1.16)) * out.width),
                int(((hy - 0.06 / 1.20) / (1.0 / 1.20)) * out.height),
            )
            for hx, hy in poly
        ]
        draw.polygon(pts, fill=0)
    out.putalpha(alpha)
    return out


def apply_plate_mask(
    rgba: Image.Image,
    plate_poly: list[list[float]] | None,
    hero_plate_poly: list[list[float]] | None = None,
) -> Image.Image:
    """Seamlessly remove foreign license plate text using Telea inpainting or perimeter fill."""
    poly = plate_poly
    if not poly and hero_plate_poly:
        # Convert hero canvas [0..1] coords (with 8% left/right, 6% top, 14% bottom shadow pad) -> cutout coords
        poly = [
            [(hx - 0.08 / 1.16) / (1.0 / 1.16), (hy - 0.06 / 1.20) / (1.0 / 1.20)]
            for hx, hy in hero_plate_poly
        ]
    if not poly or len(poly) < 3:
        return rgba
    out = rgba.copy()
    pts = [(int(px * out.width), int(py * out.height)) for px, py in poly]
    mask = Image.new("L", out.size, 0)
    ImageDraw.Draw(mask).polygon(pts, fill=255)

    if cv2 is not None:
        arr_rgb = np.array(out.convert("RGB"))
        arr_bgr = arr_rgb[:, :, ::-1].copy()
        mask_arr = np.array(mask)
        dilated = cv2.dilate(mask_arr, np.ones((5, 5), np.uint8), iterations=2)
        inpainted_bgr = cv2.inpaint(arr_bgr, dilated, inpaintRadius=8, flags=cv2.INPAINT_TELEA)
        # Soft feather composite back into original RGBA preserving alpha
        feathered = Image.fromarray(dilated, mode="L").filter(ImageFilter.GaussianBlur(radius=1.2))
        inpainted_rgba = Image.fromarray(inpainted_bgr[:, :, ::-1], mode="RGB").convert("RGBA")
        inpainted_rgba.putalpha(out.getchannel("A"))
        return Image.composite(inpainted_rgba, out, feathered)

    # Fallback perimeter-average soft fill if OpenCV is unavailable
    feathered = mask.filter(ImageFilter.GaussianBlur(radius=2.0))
    arr_rgba = np.array(out)
    m_bool = np.array(mask) > 128
    ring = ndimage.binary_dilation(m_bool, iterations=6) & ~m_bool & (arr_rgba[:, :, 3] > 20)
    avg_rgb = tuple(int(v) for v in np.median(arr_rgba[ring][:, :3], axis=0)) if np.any(ring) else (28, 34, 46)
    fill = Image.new("RGBA", out.size, (*avg_rgb, 255))
    fill.putalpha(out.getchannel("A"))
    return Image.composite(fill, out, feathered)


def build_ground_shadow_canvas(car_w: int, car_h: int) -> tuple[Image.Image, int, int]:
    """Create a transparent hero canvas containing soft ambient + contact shadows + cutout."""
    pad_x = int(car_w * 0.08)
    pad_top = int(car_h * 0.06)
    pad_bottom = int(car_h * 0.14)
    cw = car_w + pad_x * 2
    ch = car_h + pad_top + pad_bottom

    shadow = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    draw = ImageDraw.Draw(shadow)

    # Outer soft ambient floor shadow under chassis
    s_left = int(pad_x + car_w * 0.04)
    s_right = int(pad_x + car_w * 0.96)
    s_top = int(pad_top + car_h * 0.80)
    s_bottom = int(pad_top + car_h * 1.07)
    draw.ellipse([s_left, s_top, s_right, s_bottom], fill=(2, 4, 10, 175))
    shadow = shadow.filter(ImageFilter.GaussianBlur(radius=max(10, int(car_w * 0.025))))

    # Crisp dark contact core directly under wheels
    contact = Image.new("RGBA", (cw, ch), (0, 0, 0, 0))
    cdraw = ImageDraw.Draw(contact)
    cdraw.ellipse(
        [
            int(pad_x + car_w * 0.10),
            int(pad_top + car_h * 0.87),
            int(pad_x + car_w * 0.90),
            int(pad_top + car_h * 1.01),
        ],
        fill=(1, 2, 6, 215),
    )
    contact = contact.filter(ImageFilter.GaussianBlur(radius=max(5, int(car_w * 0.011))))
    combined_shadow = Image.alpha_composite(shadow, contact)
    return combined_shadow, pad_x, pad_top


def save_webp_under_limit(img: Image.Image, out_path: Path, max_kb: int) -> float:
    """Save WebP tuning quality downward cleanly until file size <= max_kb."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    for q in (90, 86, 82, 78, 74, 70, 65):
        img.save(out_path, "WEBP", quality=q, method=6)
        kb = out_path.stat().st_size / 1024.0
        if kb <= max_kb:
            return round(kb, 1)
    return round(out_path.stat().st_size / 1024.0, 1)


def fetch_raw_image(slug: str, entry: dict, session_http: requests.Session, skip_download: bool) -> Path:
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    # Use cached local file if AI-generated or already cached
    local_override = entry.get("local_raw_path")
    if local_override:
        p = ROOT / local_override if not Path(local_override).is_absolute() else Path(local_override)
        if p.exists():
            return p

    cached = CACHE_DIR / f"{slug}.jpg"
    if cached.exists() and (skip_download or cached.stat().st_size > 20_000):
        return cached
    if skip_download:
        raise FileNotFoundError(f"Offline mode requested and cache missing for {slug}: {cached}")

    url = entry["download_url"]
    time.sleep(0.35)
    resp = session_http.get(url, timeout=60)
    resp.raise_for_status()
    cached.write_bytes(resp.content)
    return cached


def process_vehicle(
    slug: str,
    entry: dict,
    rembg_session,
    http_session: requests.Session,
    studio_bg: Image.Image,
    skip_download: bool,
) -> dict:
    raw_path = fetch_raw_image(slug, entry, http_session, skip_download=skip_download)
    raw_img = Image.open(raw_path).convert("RGBA")

    # Downscale oversized 5K+ raw photo to <= 1800 px wide before rembg for speed & sharp edges
    if raw_img.width > 1800:
        ratio = 1800 / raw_img.width
        raw_img = raw_img.resize((1800, max(1, int(raw_img.height * ratio))), Image.Resampling.LANCZOS)

    cutout = remove(raw_img, session=rembg_session, post_process_mask=True)
    cutout = clean_foreground_mask(cutout)
    cutout = tight_crop_cutout(cutout)
    cutout = apply_erase_polys(cutout, entry.get("hero_erase_polys"))
    cutout = tight_crop_cutout(cutout)
    cutout = apply_plate_mask(cutout, entry.get("plate_poly"), entry.get("hero_plate_poly"))

    # (b) Transparent hero cut-out (~1400 px wide, < 300 KB)
    target_hero_car_w = min(1240, HERO_MAX_W)
    hero_scale = target_hero_car_w / max(1, cutout.width)
    hero_car_h = max(1, int(cutout.height * hero_scale))
    hero_car = cutout.resize((target_hero_car_w, hero_car_h), Image.Resampling.LANCZOS)
    hero_canvas, h_px, h_py = build_ground_shadow_canvas(hero_car.width, hero_car.height)
    hero_canvas.alpha_composite(hero_car, (h_px, h_py))
    if hero_canvas.width > HERO_MAX_W:
        s = HERO_MAX_W / hero_canvas.width
        hero_canvas = hero_canvas.resize((HERO_MAX_W, max(1, int(hero_canvas.height * s))), Image.Resampling.LANCZOS)
    hero_out = HERO_DIR / f"{slug}.webp"
    hero_kb = save_webp_under_limit(hero_canvas, hero_out, HERO_MAX_KB)

    # (a) Studio card image (800 x 480 px, < 150 KB)
    card_canvas = studio_bg.copy()
    max_car_w = int(STUDIO_CARD_W * 0.84)
    max_car_h = int(STUDIO_CARD_H * 0.72)
    scale = min(max_car_w / max(1, cutout.width), max_car_h / max(1, cutout.height))
    cw = max(1, int(cutout.width * scale))
    ch = max(1, int(cutout.height * scale))
    card_car = cutout.resize((cw, ch), Image.Resampling.LANCZOS)
    shadow_layer, spx, spy = build_ground_shadow_canvas(cw, ch)
    shadow_layer.alpha_composite(card_car, (spx, spy))

    paste_x = (STUDIO_CARD_W - shadow_layer.width) // 2
    paste_y = int(STUDIO_CARD_H * 0.86) - (spy + ch)
    paste_y = max(14, paste_y)
    card_canvas.alpha_composite(shadow_layer, (paste_x, paste_y))

    card_out = CARD_DIR / f"{slug}.webp"
    card_kb = save_webp_under_limit(card_canvas.convert("RGB"), card_out, CARD_MAX_KB)

    is_ai = entry.get("source_type") == "ai_generated"
    has_plate_mask = bool(entry.get("plate_poly") or entry.get("hero_plate_poly"))
    mod_note = "AI-generated illustration; background removed" if is_ai else (
        "modified: background removed, plate neutralized" if has_plate_mask else "modified: background removed"
    )
    print(f"OK {slug:30s} | card={card_kb:5.1f}KB ({STUDIO_CARD_W}x{STUDIO_CARD_H}) | hero={hero_kb:5.1f}KB ({hero_canvas.width}x{hero_canvas.height})")

    return {
        "slug": slug,
        "file": f"/cars/{slug}.webp",
        "hero_file": f"/cars/hero/{slug}.webp",
        "author": "AI-generated illustration" if is_ai else entry["author"],
        "license": "AI-generated illustration" if is_ai else entry["license"],
        "modified": mod_note,
        "source_type": entry.get("source_type", "wikimedia"),
        "source_url": entry.get("source_url", ""),
        "size_kb": card_kb,
        "hero_size_kb": hero_kb,
        "card_dimensions": f"{STUDIO_CARD_W}x{STUDIO_CARD_H}",
        "hero_dimensions": f"{hero_canvas.width}x{hero_canvas.height}",
    }


def write_credits(credits_rows: list[dict]) -> None:
    credits_rows.sort(key=lambda r: r["slug"])
    CREDITS_JSON_PATH.write_text(json.dumps(credits_rows, indent=2) + "\n", encoding="utf-8")

    lines = [
        "# Vehicle Photography & Studio Render Credits (`frontend/public/cars/`)",
        "",
        "All **26** vehicle images are studio-processed locally via `scripts/build_car_images.py`: transparent background removed (`rembg` `isnet-general-use`), soft studio ground shadow added, foreign plates neutralized where present, and exported as consistent `800x480` dark-studio WebP cards (`< 150 KB`) plus transparent `~1400px` hero cutouts (`< 300 KB` under `hero/`). CC BY-SA adaptations preserve the same license as required. Inline SVG silhouettes remain the final fallback.",
        "",
        "| Model Slug | Studio Card | Hero Cutout | Author / Attribution | License | Adaptation / Notes | Card Size | Source URL |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ]
    for r in credits_rows:
        src = r["source_url"] or "Generated locally (studio prompt)"
        lines.append(
            f"| `{r['slug']}` | `frontend/public{r['file']}` | `frontend/public{r['hero_file']}` | {r['author']} | {r['license']} | {r['modified']} | {r['size_kb']} KB | {src} |"
        )
    CREDITS_MD_PATH.write_text("\n".join(lines) + "\n", encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Build dark-studio and transparent hero vehicle WebP images.")
    parser.add_argument("--model", help="Rebuild a single model slug (default: build all 26 models).")
    parser.add_argument("--skip-download", action="store_true", help="Do not download; use cached raw images in scripts/.cache_raw/.")
    args = parser.parse_args()

    manifest: dict[str, dict] = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))
    selected_slugs = [args.model] if args.model else sorted(manifest.keys())
    for s in selected_slugs:
        if s not in manifest:
            raise SystemExit(f"Unknown model slug '{s}'. Available: {', '.join(sorted(manifest))}")

    try:
        rembg_sess = new_session("isnet-general-use")
    except Exception:
        rembg_sess = new_session("u2net")

    http_sess = requests.Session()
    retry = Retry(total=4, backoff_factor=1.5, status_forcelist=[429, 500, 502, 503, 504])
    http_sess.mount("https://", HTTPAdapter(max_retries=retry))
    http_sess.headers.update(
        {"User-Agent": "MobilityOS-UAE-Release24/1.0 (https://github.com/anshif20022kt/mobilityos-uae)"}
    )
    studio_bg = create_studio_background()

    existing_by_slug: dict[str, dict] = {}
    if CREDITS_JSON_PATH.exists():
        for row in json.loads(CREDITS_JSON_PATH.read_text(encoding="utf-8")):
            existing_by_slug[row["slug"]] = row

    for slug in selected_slugs:
        existing_by_slug[slug] = process_vehicle(
            slug,
            manifest[slug],
            rembg_sess,
            http_sess,
            studio_bg,
            skip_download=args.skip_download,
        )

    write_credits(list(existing_by_slug.values()))
    print(f"\nCompleted {len(selected_slugs)} model(s). Credits written to {CREDITS_MD_PATH} and {CREDITS_JSON_PATH}.")


if __name__ == "__main__":
    main()
