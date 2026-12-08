# Studio Vehicle Image Pipeline (`scripts/build_car_images.py`)

Reproducible offline-capable studio image pipeline for **MOBILITYOS UAE** (Release 2.4).

## What It Generates

For every vehicle in `scripts/car_sources.json` (all 26 seeded models):

1. **Card Image** (`frontend/public/cars/<slug>.webp`): `800 x 480` WebP (`< 150 KB`) composited onto a unified dark studio gradient (`#080d1a` -> `#172542` -> `#0b1222`) with a soft overhead spotlight and two-layer ground shadow.
2. **Hero Transparent Cut-out** (`frontend/public/cars/hero/<slug>.webp`): Up to `1400 px` wide transparent WebP (`< 300 KB`) with soft ground shadow beneath the tires for the hero showcase / photo-tilt stage.
3. **Attribution Sync**: Automatically regenerates `frontend/public/cars/CREDITS.md` and `frontend/src/data/carPhotoCredits.json` with author, source URL, license (`CC0` / `CC BY-SA 4.0` / `AI-generated illustration`), and exact adaptation notice (`"modified: background removed"`).

## Usage

First-time setup inside `scripts/.venv` (Python 3.12):

```bash
python3.12 -m venv scripts/.venv
scripts/.venv/bin/pip install "rembg[cpu]" pillow numpy requests
```

Build all 26 studio assets (downloads verified Wikimedia Commons sources into gitignored `scripts/.cache_raw/`, then runs `rembg` offline):

```bash
scripts/.venv/bin/python scripts/build_car_images.py
```

Rebuild a single model cleanly:

```bash
scripts/.venv/bin/python scripts/build_car_images.py --model 530i-m-sport
```

Run completely offline using previously cached raw sources or local `.cache_raw/` assets:

```bash
scripts/.venv/bin/python scripts/build_car_images.py --skip-download
```
