"""Real Tesseract (ara+eng) OCR extraction with pypdf and pasted-text fallback."""

import io
import shutil
import subprocess
import tempfile
from pathlib import Path

from PIL import Image
from pypdf import PdfReader


def _run_tesseract_binary(image_path: Path) -> str:
    tesseract_bin = shutil.which("tesseract")
    if not tesseract_bin:
        return ""
    try:
        proc = subprocess.run(
            [tesseract_bin, str(image_path), "stdout", "-l", "ara+eng", "--psm", "6"],
            capture_output=True,
            text=True,
            timeout=25,
            check=False,
        )
        if proc.returncode == 0 and proc.stdout.strip():
            return proc.stdout.strip()
        # Fallback to eng-only if Arabic traineddata is absent locally
        proc_eng = subprocess.run(
            [tesseract_bin, str(image_path), "stdout", "-l", "eng", "--psm", "6"],
            capture_output=True,
            text=True,
            timeout=25,
            check=False,
        )
        if proc_eng.returncode == 0:
            return proc_eng.stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""
    return ""


def _ocr_scanned_pdf(pdf_bytes: bytes) -> str:
    pdftoppm_bin = shutil.which("pdftoppm")
    tesseract_bin = shutil.which("tesseract")
    if not (pdftoppm_bin and tesseract_bin):
        return ""
    with tempfile.TemporaryDirectory() as tmpdir:
        tmp_path = Path(tmpdir)
        pdf_file = tmp_path / "input.pdf"
        pdf_file.write_bytes(pdf_bytes)
        try:
            subprocess.run(
                [pdftoppm_bin, "-png", "-r", "180", "-f", "1", "-l", "3", str(pdf_file), str(tmp_path / "page")],
                capture_output=True,
                timeout=30,
                check=False,
            )
        except (OSError, subprocess.SubprocessError):
            return ""
        chunks: list[str] = []
        for page_img in sorted(tmp_path.glob("page-*.png")):
            text = _run_tesseract_binary(page_img)
            if text:
                chunks.append(text)
        return "\n".join(chunks).strip()


def _ocr_image_bytes(raw_bytes: bytes, filename: str) -> tuple[str, str]:
    try:
        img = Image.open(io.BytesIO(raw_bytes))
        meta_marker = f"[IMAGE {img.format} {img.width}x{img.height}px]"
    except Exception:
        return "", "pasted_text_fallback"

    if shutil.which("tesseract"):
        with tempfile.TemporaryDirectory() as tmpdir:
            ext = Path(filename).suffix.lower() or ".png"
            target = Path(tmpdir) / f"upload{ext}"
            target.write_bytes(raw_bytes)
            ocr_text = _run_tesseract_binary(target)
            if ocr_text:
                return ocr_text, "tesseract_ara_eng"

    return meta_marker, "pasted_text_fallback"


def extract_document_text(
    raw_bytes: bytes,
    filename: str,
    mime_type: str,
    manual_text_hint: str | None = None,
) -> tuple[str, str]:
    """Extract text via pypdf/Tesseract (ara+eng), falling back cleanly to pasted hint text."""
    extracted_text = ""
    engine = "pasted_text_fallback"
    lower_name = filename.lower()
    lower_mime = mime_type.lower()

    if "pdf" in lower_mime or lower_name.endswith(".pdf"):
        try:
            reader = PdfReader(io.BytesIO(raw_bytes))
            extracted_text = "\n".join(page.extract_text() or "" for page in reader.pages).strip()
            if extracted_text:
                engine = "pypdf_text"
        except Exception:
            extracted_text = ""

        if len(extracted_text) < 25:
            scanned_text = _ocr_scanned_pdf(raw_bytes)
            if scanned_text:
                extracted_text = scanned_text
                engine = "tesseract_ara_eng"
    elif lower_mime.startswith("image/") or lower_name.endswith((".png", ".jpg", ".jpeg")):
        extracted_text, engine = _ocr_image_bytes(raw_bytes, filename)
    else:
        extracted_text = raw_bytes.decode("utf-8", errors="ignore").strip()
        engine = "plain_text" if extracted_text else "pasted_text_fallback"

    if manual_text_hint and manual_text_hint.strip():
        hint = manual_text_hint.strip()
        extracted_text = f"{extracted_text}\n{hint}".strip() if extracted_text else hint
        if engine == "pasted_text_fallback":
            engine = "pasted_text_fallback"

    return extracted_text, engine
