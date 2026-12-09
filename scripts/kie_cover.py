"""Автоматическая генерация вертикальной обложки 9:16 через Kie.ai API."""
from __future__ import annotations

from pathlib import Path
from tempfile import TemporaryDirectory

from kie_gifs import (
    MODEL_I2I,
    MODEL_T2I,
    KieError,
    KieTaskError,
    create_task,
    download,
    result_url,
    soften_prompt,
    upload_reference,
)
from studio_client import env_value


def _cover_payload(prompt_text: str, aspect_ratio: str, input_urls: list[str] | None = None) -> dict:
    body = {
        "prompt": prompt_text,
        "aspect_ratio": aspect_ratio,
        "background": "opaque",
        "output_format": "png",
    }
    if input_urls:
        body["input_urls"] = input_urls
        return {"model": MODEL_I2I, "input": body}
    return {"model": MODEL_T2I, "input": body}


def generate_cover_via_kie(
    slug: str,
    prompt_text: str,
    out_png: Path,
    *,
    ref_path: Path | None = None,
) -> Path:
    """Генерирует обложку 9:16 через Kie.ai API и сохраняет исходный PNG в out_png."""
    key = env_value("KIE_API_KEY")
    if not key:
        raise ValueError("Укажите KIE_API_KEY в разделе «Настройки» -> «Ключи и боты».")

    clean_prompt = str(prompt_text or "").strip()
    if not clean_prompt:
        raise ValueError("Промпт обложки пустой.")

    input_urls: list[str] | None = None
    if ref_path is not None and ref_path.is_file():
        input_urls = [upload_reference(key, ref_path)]

    attempts = [clean_prompt]
    softened = soften_prompt(clean_prompt)
    if softened and softened != clean_prompt:
        attempts.append(softened)

    out_png = Path(out_png)
    out_png.parent.mkdir(parents=True, exist_ok=True)
    last_error: Exception | None = None

    for idx, candidate in enumerate(attempts, 1):
        for ratio in ("9:16", "2:3"):
            try:
                print(f"[Kie.ai] Генерация обложки {slug} ({ratio}, попытка {idx}/{len(attempts)})...", flush=True)
                task_id = create_task(
                    key,
                    f"{slug}:cover",
                    _cover_payload(candidate, ratio, input_urls),
                    lambda _: None,
                )
                media_url = result_url(key, task_id)
                with TemporaryDirectory(dir=out_png.parent, prefix=".kie-cover-") as tmp:
                    raw = Path(tmp) / "cover.png"
                    download(media_url, raw)
                    raw.replace(out_png)
                print(f"[OK] Обложка сгенерирована через Kie.ai: {out_png}", flush=True)
                return out_png
            except (KieError, KieTaskError) as err:
                last_error = err
                if getattr(err, "auth_or_balance", False):
                    raise ValueError(str(err)) from err
                err_low = str(err).lower()
                if ratio == "9:16" and getattr(err, "code", None) in {400, 422} and (
                    "aspect" in err_low or "ratio" in err_low or "9:16" in err_low
                ):
                    continue
                if getattr(err, "prompt_rejected", False) and idx < len(attempts):
                    break
                raise ValueError(str(err)) from err

    raise ValueError(str(last_error) if last_error else "Не удалось сгенерировать обложку через Kie.ai.")
