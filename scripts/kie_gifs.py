"""Генерация GIF через Kie.ai (gpt-image-2-6-economy) и подключение к плану выпуска."""
import base64
from concurrent.futures import ThreadPoolExecutor, as_completed
import fcntl
import hashlib
import json
import mimetypes
import re
import shutil
import subprocess
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError
from urllib.parse import urlencode, urlsplit
from urllib.request import Request, urlopen

from PIL import Image, ImageOps

from gif_assets import ASPECTS, build_gif_review_sheet, prepare_gif, prepare_image, publish_gif
from studio_client import env_value, gif_mode
from studio_preview import details, gif_signature, load_gif_fallback, plan_path
from sync_design_system import ROOT_DIR, atomic_write
from unpack_gif import unpack_gif

MODEL_T2I = "gpt-image-2-6/economy-text-to-image"
MODEL_I2I = "gpt-image-2-6/economy-image-to-image"
UPLOAD_URL = "https://kieai.redpandaai.co/api/file-base64-upload"
CREDITS_PER_GIF = 5
SIZES = {"square": ("1:1", (4, 4)), "wide": ("16:9", (16, 9)), "portrait": ("2:3", (3, 4))}
PROMPTS_TOOL = ROOT_DIR / "tools/chatgpt_generator/manual_sticker.mjs"
RATE_DIR = Path.home() / ".cache/flow-reels/kie"
REQUEST_LIMIT = 20
REQUEST_WINDOW = 10.25
POLL_TIMEOUT = 180
REJECTED_REQUESTS = {400, 401, 402, 403, 404, 422, 429}
TRANSIENT_RESPONSE_CODES = {429, 500, 502, 503, 504}
AUTH_BALANCE_CODES = {401, 402, 403}
MAX_PROMPT_ATTEMPTS = 3

TRIGGER_REPLACEMENTS = (
    (r"\bвзрыв[а-яё]*\b", "яркий геометрический импульс"),
    (r"\bбомб[а-яё]*\b", "сигнальный маркер"),
    (r"\bоружи[а-яё]*\b", "ретро-устройство"),
    (r"\bатак[а-яё]*\b", "интенсивный поток"),
    (r"\bвзлом[а-яё]*\b", "цифровая головоломка"),
    (r"\bхакер[а-яё]*\b", "специалист в очках за терминалом"),
    (r"\bкров[а-яё]*\b", "алая капля чернил"),
    (r"\bубий[а-яё]*\b", "блокировка"),
    (r"\bвойн[а-яё]*\b", "соревнование"),
    (r"\bвирус[а-яё]*\b", "пиксельный баг"),
    (r"\bшприц[а-яё]*\b", "пипетка"),
    (r"\bинъекц[а-яё]*\b", "быстрая загрузка"),
    (r"\bнарко[а-яё]*\b", "яркая капсула"),
    (r"\bexplosion\w*\b", "energetic geometric burst"),
    (r"\bbomb\w*\b", "warning beacon"),
    (r"\bweapon\w*\b", "retro mechanical tool"),
    (r"\bgun\w*\b", "stylized pointer"),
    (r"\battack\w*\b", "rapid data pulse"),
    (r"\bhack(?:ing|er|s)?\b", "digital puzzle lock"),
    (r"\bblood\w*\b", "crimson ink drop"),
    (r"\bkill\w*\b", "stop signal"),
    (r"\bwar\b", "contest"),
    (r"\bvirus\w*\b", "pixel glitch bug"),
    (r"\bsyringe\w*\b", "dropper icon"),
    (r"\binject(?:ion|ing)?\b", "data stream"),
    (r"\bdrug\w*\b", "abstract capsule"),
)


POLICY_KEYWORDS = (
    "copyright", "trademark", "intellectual property", "infringement",
    "policy", "safety", "nsfw", "prohibited", "moderation",
    "violat", "sensitive", "celebrity", "public figure", "blocked",
    "restricted", "inappropriate", "harmful",
)


def _is_policy_error(low_message: str) -> bool:
    return any(token in low_message for token in POLICY_KEYWORDS)


class KieError(ValueError):
    def __init__(self, code, message, retry_after=None):
        super().__init__(message)
        self.code = code
        self.retry_after = retry_after
        low = message.lower()
        self.auth_or_balance = code in AUTH_BALANCE_CODES or any(
            token in low for token in ("credit", "balance", "insufficient", "unauthorized", "api key", "invalid key")
        )
        self.prompt_rejected = not self.auth_or_balance and code in {400, 422}
        self.policy_blocked = self.prompt_rejected and _is_policy_error(low)


class KieTaskError(ValueError):
    def __init__(self, state, key):
        code = str(state.get("failCode") or "не указан")
        message = str(state.get("failMsg") or "Kie.ai не указал причину").replace(key, "[ключ]")
        super().__init__(f"Kie.ai завершил генерацию с ошибкой ({code}): {message}")
        low = message.lower()
        credits = state.get("creditsConsumed")
        self.auth_or_balance = code in {"401", "402", "403"} or any(
            token in low for token in ("credit", "balance", "insufficient", "unauthorized", "api key")
        )
        self.retryable_internal = (code == "500" or low.startswith("internal error")) and credits in (
            None, 0, "0", "0.0",
        )
        self.prompt_rejected = not self.auth_or_balance and not self.retryable_internal
        self.policy_blocked = self.prompt_rejected and _is_policy_error(low)


class KieFallbackError(ValueError):
    pass


def request(key, endpoint, payload=None, *, base_url="https://api.kie.ai/api/v1/"):
    url = base_url + endpoint if not endpoint.startswith("https://") else endpoint
    headers = {"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "FlowReels/1.0"}
    body = json.dumps(payload).encode() if payload is not None else None
    try:
        with urlopen(Request(url, data=body, headers=headers), timeout=45) as response:
            result = json.load(response)
    except HTTPError as err:
        detail = ""
        try:
            err_body = json.loads(err.read().decode("utf-8", errors="replace"))
            detail = str(err_body.get("msg") or err_body.get("message") or "").strip()
        except Exception:
            detail = ""
        msg = f"Kie.ai вернул HTTP {err.code}" + (f": {detail}" if detail else "")
        raise KieError(err.code, msg.replace(key, "[ключ]"), err.headers.get("Retry-After")) from None
    if result.get("code") != 200:
        code = result.get("code")
        message = str(result.get("msg", "")).replace(key, "[ключ]")
        raise KieError(code, f"Kie.ai вернул код {code}: {message}")
    return result.get("data")


def _plural_ru(n: int, one: str, few: str, many: str) -> str:
    n_abs = abs(int(n))
    if 11 <= (n_abs % 100) <= 19:
        return many
    last = n_abs % 10
    if last == 1:
        return one
    if 2 <= last <= 4:
        return few
    return many


def balance_summary(credits) -> dict:
    """Рассчитывает остаток генераций GIF и примерное число роликов по текущей настройке gif_count."""
    from studio_production import resolve_gif_count
    ds_path = ROOT_DIR / "design-system.json"
    ds = json.loads(ds_path.read_text(encoding="utf-8")) if ds_path.is_file() else {}
    gif_per_reel = resolve_gif_count(ds.get("production"))
    credit_val = float(credits)
    generations = max(0, int(credit_val // CREDITS_PER_GIF))
    reels_exact = (generations / gif_per_reel) if gif_per_reel > 0 else 0.0
    reels_whole = int(generations // gif_per_reel) if gif_per_reel > 0 else 0
    gen_word = _plural_ru(generations, "генерация", "генерации", "генераций")
    if gif_per_reel <= 0:
        reels_text = "в настройках выбран режим без GIF (0 шт)"
    elif generations == 0:
        reels_text = f"0 роликов (по {gif_per_reel} GIF)"
    elif generations % gif_per_reel == 0:
        reel_word = _plural_ru(reels_whole, "ролик", "ролика", "роликов")
        reels_text = f"~{reels_whole} {reel_word} (по {gif_per_reel} GIF)"
    else:
        reels_text = f"~{reels_exact:.1f} ролика (по {gif_per_reel} GIF)"
    credit_fmt = str(int(credit_val)) if credit_val.is_integer() else f"{credit_val:.1f}"
    text = f"кредитов: {credit_fmt} | {generations} {gen_word} | {reels_text}"
    return {
        "credits": credit_val,
        "generations": generations,
        "gifPerReel": gif_per_reel,
        "reelsApprox": round(reels_exact, 1),
        "summary": text,
    }


def test_kie_key(key: str) -> tuple[bool, str]:
    """Проверяет ключ Kie.ai и баланс кредитов с расчётом генераций и роликов."""
    if not key or key.startswith("your_"):
        return False, "ключ не задан или оставлен по умолчанию"
    try:
        credits = request(key, "chat/credit")
        info = balance_summary(credits)
        return True, f"доступ подтвержден ({info['summary']})"
    except KieError as err:
        return False, str(err)
    except Exception as err:
        return False, str(err)


def upload_reference(key: str, path: Path) -> str:
    """Загружает локальное референсное изображение на временный хостинг Kie.ai для image-to-image."""
    if not path.is_file():
        raise ValueError(f"Референсное изображение не найдено: {path}")
    mime, _ = mimetypes.guess_type(path.name)
    if mime not in {"image/png", "image/jpeg", "image/webp", "image/gif"}:
        mime = "image/png"
    b64 = base64.b64encode(path.read_bytes()).decode("ascii")
    data = request(
        key,
        UPLOAD_URL,
        {"base64Data": f"data:{mime};base64,{b64}", "uploadPath": "flow-reels/refs", "fileName": path.name},
        base_url="",
    )
    url = (data or {}).get("downloadUrl")
    if not url or urlsplit(url).scheme != "https":
        raise ValueError(f"Kie.ai не вернул HTTPS-ссылку после загрузки {path.name}")
    return url


def resolve_input_urls(key: str, refs, search_dirs) -> list[str]:
    if not refs:
        return []
    if isinstance(refs, str):
        refs = [refs]
    urls = []
    for raw in refs:
        text = str(raw or "").strip()
        if not text:
            continue
        if urlsplit(text).scheme == "https":
            urls.append(text)
            continue
        candidate = Path(text)
        if not candidate.is_absolute():
            found = next((base / candidate for base in search_dirs if (base / candidate).is_file()), None)
            candidate = found if found is not None else (ROOT_DIR / candidate)
        urls.append(upload_reference(key, candidate.resolve()))
    return urls[:16]


def generation_window(cooldown=None):
    """Резервирует отправку или возвращает время ожидания для всех процессов студии."""
    RATE_DIR.mkdir(mode=0o700, parents=True, exist_ok=True)
    state_path = RATE_DIR / "generation-window.json"
    with (RATE_DIR / "generation-window.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        state = json.loads(state_path.read_text()) if state_path.is_file() else {}
        now = time.time()
        recent = [sent for sent in state.get("sent", []) if 0 <= now - sent < REQUEST_WINDOW]
        retry_at = state.get("retry_at", 0)
        if cooldown is not None:
            retry_at = max(retry_at, now + cooldown)
        else:
            wait = max(0, retry_at - now)
            if len(recent) >= REQUEST_LIMIT:
                wait = max(wait, recent[0] + REQUEST_WINDOW - now)
            if wait > 0:
                return wait
            recent.append(now)
        atomic_write(state_path, json.dumps({"sent": recent, "retry_at": retry_at}))
    return 0


def create_task(key, item_name, payload, set_inflight):
    waiting_reported = False
    for attempt in range(3):
        while wait := generation_window():
            if not waiting_reported:
                print(f"[Kie.ai] {item_name}: ожидание свободного места в очереди отправки", flush=True)
                waiting_reported = True
            time.sleep(wait)
        set_inflight(True)
        try:
            return request(key, "jobs/createTask", payload)["taskId"]
        except KieError as err:
            if err.code in REJECTED_REQUESTS:
                set_inflight(False)
            if err.code != 429:
                raise
            try:
                pause = max(REQUEST_WINDOW, float(err.retry_after))
            except (TypeError, ValueError):
                pause = REQUEST_WINDOW
            generation_window(cooldown=pause)
            if attempt == 2:
                raise
            print(f"[Kie.ai] {item_name}: сервис вернул 429, повторим отправку после паузы", flush=True)


def _sanitize_text(text: str) -> str:
    cleaned = text
    for pattern, replacement in TRIGGER_REPLACEMENTS:
        cleaned = re.sub(pattern, replacement, cleaned, flags=re.IGNORECASE)
    return cleaned


def soften_prompt(prompt: str) -> str:
    """Смягчает жёсткие директивы и потенциально чувствительные слова, сохраняя стиль и сюжет."""
    softened = _sanitize_text(prompt)
    replacements = (
        ("CRITICAL TEXT REQUIREMENT:", "Visible text requirement:"),
        ("CRITICAL REQUIREMENT:", "Output requirement:"),
        ("ABSOLUTELY NO", "Avoid any"),
        ("MUST inherit", "inherit"),
        ("MUST be", "should be"),
        ("MUST ", ""),
        ("Do NOT introduce", "Avoid introducing"),
        ("STRICTLY ", ""),
        ("strictly follow", "follow"),
        ("NO text, NO letters, NO numbers, NO labels anywhere inside the artwork.",
         "Clean visual illustration without text, letters, or numbers."),
    )
    for src, dst in replacements:
        softened = softened.replace(src, dst)
    return re.sub(r"\n{3,}", "\n\n", softened).strip()


def simplify_prompt(prompt: str) -> str:
    """Формирует упрощённый чистый промпт из ключевых секций без жёстких негативных ограничений."""
    lines = [line.strip() for line in _sanitize_text(prompt).splitlines() if line.strip()]
    keep_prefixes = (
        "Subject:",
        "Subject & Motion:",
        "Frame rate:",
        "Aspect Ratio:",
        "Art style:",
        "Studio Brand Palette",
        "Background color",
        "CRITICAL TEXT REQUIREMENT:",
        "Visible text requirement:",
    )
    kept = [line for line in lines if line.startswith(keep_prefixes)]
    if not kept:
        kept = lines[:4]
    kept = [
        line.replace("CRITICAL TEXT REQUIREMENT:", "Visible text:")
        .replace("MUST be 100% pure flat uniform", "is flat uniform")
        .replace("MUST inherit exact video colors for unified look", "uses these colors")
        for line in kept
    ]
    kept.append("Smooth looping 9 FPS animated GIF sticker, centered clean composition, static flat background.")
    return "\n".join(kept)


STYLE_DESCRIPTIONS = {
    "illustration": "Bold 2D retro comic book and vintage Risograph ink illustration with confident outlines and flat cel fills",
    "neon": "Crisp minimalist vector neon line-art motion graphic on a deep dark background with localized glow",
    "minimal": "Ultra-clean Swiss minimalist flat vector motion graphic with precise geometry and breathing space",
    "clay": "Stylized matte 3D clay and plasticine volumetric animation with crisp silhouette and diffuse lighting",
    "blueprint": "Clean precision isometric technical schematic and diagram with animated node flow pulses",
    "collage": "Tactile layered paper-cutout stop-motion collage with crisp die-cut edges and matte paper grain",
    "ui": "Clean pixel-accurate software UI card, terminal or chat interface mockup with crisp outlines",
    "photo": "High-contrast editorial photographic cutout collage with subtle halftone screen-print edge texture",
}

LOOP_GUIDANCE = {
    "ping_pong": (
        "centered subject with clean margins, fixed camera, distinct start -> peak comic action -> brief hold -> smooth return to frame 1"
    ),
    "conveyor": (
        "directional conveyor framing with clean outer margins, continuous endless flow entering one side, transforming in the center, and exiting the opposite edge (NO backward reverse)"
    ),
    "split": (
        "bold 50/50 split-screen comparative framing inside clean margins showing problem state vs active solution (or animated wipe across the frame)"
    ),
    "closeup": (
        "dynamic macro close-up framing focused tightly on hands or interactive detail, tactile micro-action with comic impact lines and subtle punch-in"
    ),
    "xray": (
        "cutaway X-ray cross-section framing where the outer shell holds steady while internal gears and signal pulses circulate continuously"
    ),
    "kinetic_type": (
        "bold typographic poster framing where lettering itself is the physical hero with stamp impact, mechanical counter flip, or squash-and-stretch"
    ),
    "morph": (
        "clean central transformation stage with generous breathing room, fluid metamorphosis unfolding from initial shape into resulting form"
    ),
}


def _extract_line(prompt: str, prefix: str) -> str:
    for line in prompt.splitlines():
        if line.startswith(prefix):
            return line.split(":", 1)[1].strip()
    return ""


def _compact_kie_prompt(item: dict, *, sanitize: bool = False, minimal: bool = False) -> str:
    is_image = item.get("type") == "image"
    raw_subject = str(
        item.get("rawPrompt")
        or _extract_line(item["prompt"], "Subject:")
        or _extract_line(item["prompt"], "Subject & Motion:")
        or item["prompt"]
    ).strip().rstrip(".")
    if sanitize:
        raw_subject = _sanitize_text(raw_subject).rstrip(".")
    text_val = str(item.get("text") or "").strip()
    if sanitize and text_val:
        text_val = _sanitize_text(text_val)
    pal = item.get("palette") or {}
    bg_hex = str(pal.get("card") or "#FFFFFF").strip().upper()
    ink_hex = str(pal.get("ink") or "#111111").strip().upper()
    accent_hex = str(pal.get("accent") or "#FD3820").strip().upper()
    deep_hex = str(pal.get("accentDark") or accent_hex).strip().upper()
    extra_hexes = []
    seen_hexes = {bg_hex, ink_hex, accent_hex, deep_hex}
    for raw_hex in [pal.get("highlight"), *(pal.get("extraAccents") or []), *(pal.get("accents") or [])]:
        cand = str(raw_hex or "").strip().upper()
        if re.fullmatch(r"#[0-9A-F]{6}", cand) and cand not in seen_hexes:
            seen_hexes.add(cand)
            extra_hexes.append(cand)
    palette_parts = [f"flat uniform {bg_hex} background edge-to-edge", f"ink {ink_hex}", f"primary accent {accent_hex}"]
    if deep_hex != accent_hex and deep_hex not in {bg_hex, ink_hex}:
        palette_parts.append(f"deep accent {deep_hex}")
    if extra_hexes:
        palette_parts.append(f"secondary accents {', '.join(extra_hexes)}")
    palette_line = "Palette: " + ", ".join(palette_parts) + "."
    minimal_colors_list = []
    for raw_hex in [ink_hex, accent_hex, *extra_hexes]:
        if raw_hex and raw_hex != bg_hex and raw_hex not in minimal_colors_list:
            minimal_colors_list.append(raw_hex)
    minimal_colors = ", ".join(minimal_colors_list) if minimal_colors_list else f"{ink_hex}, {accent_hex}"
    style_key = str(item.get("style") or "illustration")
    art_line = _extract_line(item.get("prompt", ""), "Art style:").rstrip(".")
    style_desc = art_line or STYLE_DESCRIPTIONS.get(style_key, STYLE_DESCRIPTIONS["illustration"])
    if sanitize:
        style_desc = STYLE_DESCRIPTIONS.get(style_key, STYLE_DESCRIPTIONS["illustration"])
    loop_key = str(item.get("loopMode") or "ping_pong")
    loop_desc = LOOP_GUIDANCE.get(loop_key, LOOP_GUIDANCE["ping_pong"])
    avoid_line = _extract_line(item.get("prompt", ""), "Avoid:").rstrip(".")
    text_clause = (
        f'Large, bold, perfectly legible Russian Cyrillic uppercase text integrated cleanly into the scene: "{text_val.upper()}". No typos, no Latin letters.'
        if text_val else "No text or letters."
    )
    if is_image:
        if minimal:
            return (
                f"Static single-frame artwork (PNG, NOT animated): {raw_subject}. "
                f"Flat uniform {bg_hex} background, {minimal_colors} colors. "
                f"{text_clause} Static flat background, single clean frame."
            )
        return (
            f"Static single-frame editorial artwork (PNG, NOT animated).\n"
            f"Subject: {raw_subject}.\n"
            f"Style: {style_desc}.\n"
            f"{palette_line}\n"
            f"{text_clause}\n"
            + (f"Avoid: {avoid_line}.\n" if avoid_line else "")
            + "Composition: centered subject with clean margins, single clean frame, static flat background, NO sprite grid."
        )
    if minimal:
        return (
            f"Animated looping GIF sticker (9 FPS): {raw_subject}. "
            f"Flat uniform {bg_hex} background, {minimal_colors} colors. "
            f"{text_clause} Smooth loop, static background."
        )
    return (
        f"Animated looping GIF sticker (9 FPS).\n"
        f"Subject & Motion: {raw_subject}.\n"
        f"Style: {style_desc}.\n"
        f"{palette_line}\n"
        f"{text_clause}\n"
        + (f"Avoid: {avoid_line}.\n" if avoid_line else "")
        + f"Composition & Loop: {loop_desc}; static flat background."
    )


def prompt_variants(item_or_prompt) -> list[str]:
    """Возвращает до 3 компактных вариантов промпта для Kie.ai без противоречий и перегрузки."""
    if isinstance(item_or_prompt, dict):
        candidates = (
            _compact_kie_prompt(item_or_prompt, sanitize=False, minimal=False),
            _compact_kie_prompt(item_or_prompt, sanitize=True, minimal=False),
            _compact_kie_prompt(item_or_prompt, sanitize=True, minimal=True),
        )
    else:
        prompt = str(item_or_prompt)
        candidates = (prompt.strip(), soften_prompt(prompt), simplify_prompt(prompt))
    variants = []
    for candidate in candidates:
        if candidate and candidate not in variants:
            variants.append(candidate)
    return variants[:MAX_PROMPT_ATTEMPTS]


def payload_for(item, prompt_text: str, input_urls: list[str] | None = None, *, frame_count: str | None = None):
    aspect_ratio = SIZES[item["aspect"]][0]
    is_image = item.get("type") == "image"
    if is_image:
        if input_urls:
            return {
                "model": MODEL_I2I,
                "input": {
                    "prompt": prompt_text,
                    "input_urls": input_urls,
                    "aspect_ratio": aspect_ratio,
                    "background": "opaque",
                    "output_format": "png",
                },
            }
        return {
            "model": MODEL_T2I,
            "input": {
                "prompt": prompt_text,
                "aspect_ratio": aspect_ratio,
                "background": "opaque",
                "output_format": "png",
            },
        }
    if input_urls:
        grid_instruction = (
            "\nCreate a clean 4x4 sprite-sheet grid (4 columns x 4 rows = 16 sequential animation frames) "
            "ordered left-to-right, top-to-bottom on a 100% flat uniform background with NO grid lines, NO borders, "
            "and NO frame numbers. Keep the subject aligned identically in every cell for a smooth 9 FPS loop."
        )
        return {
            "model": MODEL_I2I,
            "input": {
                "prompt": prompt_text + grid_instruction,
                "input_urls": input_urls,
                "aspect_ratio": aspect_ratio,
                "background": "opaque",
                "output_format": "png",
            },
        }
    loop_mode = str(item.get("loopMode") or "ping_pong")
    req_frames = str(item.get("frames") or "").strip()
    if frame_count:
        frames = str(frame_count)
    elif req_frames in {"9", "16"}:
        frames = req_frames
    elif item["aspect"] == "square" or loop_mode in {"conveyor", "split", "morph", "xray", "closeup", "kinetic_type"}:
        frames = "16"
    else:
        frames = "9"
    return {
        "model": MODEL_T2I,
        "input": {
            "prompt": prompt_text,
            "aspect_ratio": aspect_ratio,
            "background": "opaque",
            "output_format": "gif",
            "frame_count": frames,
            "frame_duration_ms": 110,
        },
    }


def result_url(key, task_id, timeout=POLL_TIMEOUT):
    deadline = time.monotonic() + max(0, timeout)
    delay = 2
    endpoint = "jobs/recordInfo?" + urlencode({"taskId": task_id})
    while True:
        try:
            state = request(key, endpoint)
        except KieError as err:
            if err.code not in TRANSIENT_RESPONSE_CODES:
                raise
            state = {}
        except OSError:
            state = {}
        if state.get("state") == "success":
            urls = json.loads(state["resultJson"]).get("resultUrls") or []
            if not urls or urlsplit(urls[0]).scheme != "https":
                raise ValueError("Kie.ai вернул результат без HTTPS-ссылки")
            return urls[0]
        if state.get("state") == "fail":
            raise KieTaskError(state, key)
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            break
        time.sleep(min(delay, remaining))
        delay = min(delay * 2, 12)
    raise KieError(504, f"Kie.ai не завершил задачу за {POLL_TIMEOUT // 60} мин (задача зависла)")


def download(url, target):
    with urlopen(url, timeout=45) as response, target.open("wb") as file:
        shutil.copyfileobj(response, file)


def sprite_sheet_to_gif(source_png: Path, target_gif: Path, aspect: str, cols: int = 4, rows: int = 4, duration_ms: int = 110):
    """Нарезает 4x4 PNG-лист из economy-image-to-image в зацикленный GIF."""
    ratio_w, ratio_h = ASPECTS[aspect]
    with Image.open(source_png) as sheet:
        sheet_rgb = sheet.convert("RGB")
        cell_w = sheet_rgb.width // cols
        cell_h = sheet_rgb.height // rows
        if cell_w < 32 or cell_h < 32:
            raise ValueError("Слишком маленькое изображение для нарезки кадров")
        trim_x = max(2, cell_w // 40)
        trim_y = max(2, cell_h // 40)
        sample_w = max(16, cell_w - trim_x * 2)
        sample_h = max(16, cell_h - trim_y * 2)
        scale = max((sample_w + ratio_w - 1) // ratio_w, (sample_h + ratio_h - 1) // ratio_h)
        target_size = (ratio_w * scale, ratio_h * scale)
        bg = sheet_rgb.getpixel((0, 0))
        frames = []
        for r in range(rows):
            for c in range(cols):
                left = c * cell_w + trim_x
                top = r * cell_h + trim_y
                cell = sheet_rgb.crop((left, top, left + sample_w, top + sample_h))
                frames.append(ImageOps.pad(cell, target_size, color=bg))
        frames[0].save(target_gif, save_all=True, append_images=frames[1:], duration=duration_ms, loop=0)


def _materialize_downloaded_media(raw: Path, target_file: Path, aspect: str, is_i2i: bool, is_image: bool):
    if is_image:
        prepare_image(raw, target_file, aspect)
        frames_dir = target_file.with_suffix("")
        frames_dir.mkdir(parents=True, exist_ok=True)
        shutil.copy2(target_file, frames_dir / "f_0.png")
        return
    if is_i2i:
        with Image.open(raw) as img:
            is_gif = img.format == "GIF" and getattr(img, "is_animated", False)
        if not is_gif:
            assembled = raw.with_suffix(".assembled.gif")
            sprite_sheet_to_gif(raw, assembled, aspect)
            prepare_gif(assembled, target_file, aspect)
            unpack_gif(target_file, target_file.with_suffix(""), max_frames=0, keep_background=True)
            return
    prepare_gif(raw, target_file, aspect)
    unpack_gif(target_file, target_file.with_suffix(""), max_frames=0, keep_background=True)


def _retry_hint(slug: str, names: list[str], fallback_prompts: Path) -> str:
    joined = ", ".join(sorted(names))
    first = sorted(names)[0]
    return (
        f"Отклонено Kie.ai для: {joined}. "
        f"Проанализируй причину отказа выше, сильно переосмысли визуальный сюжет (замени конфликтный бренд/объект на образную метафору или упрости сцену) "
        f"и перезапусти: ./reel gif {slug} --regenerate {first} --prompt \"<новый сюжет>\". "
        f"Не обращайся к пользователю за ручной генерацией, пока 3+ разных концептуальных переформулировки не отклонены ({fallback_prompts})."
    )


def fetch_gif(key, item, job_file, gif, input_urls=None):
    variants = prompt_variants(item)
    jobs = json.loads(job_file.read_text()) if job_file.is_file() else {}
    last_error = None
    is_image = isinstance(item, dict) and item.get("type") == "image"
    kind_label = "картинка" if is_image else "GIF"
    raw_subject = str(
        item.get("rawPrompt")
        or _extract_line(variants[0], "Subject:")
        or _extract_line(variants[0], "Subject & Motion:")
        or variants[0]
    ) if isinstance(item, dict) else variants[0]
    raw_text = str(item.get("text") or "") if isinstance(item, dict) else ""
    subject_sanitized = (_sanitize_text(raw_subject) != raw_subject) or bool(raw_text and _sanitize_text(raw_text) != raw_text)
    policy_retried = False

    def save_job():
        atomic_write(job_file, json.dumps(jobs))

    for attempt_idx, prompt_text in enumerate(variants, start=1):
        fc = "9" if (attempt_idx > 1 and not is_image) else None
        payload = payload_for(item, prompt_text, input_urls=input_urls, frame_count=fc)
        signature = hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()
        existing = jobs.get(signature)
        job = existing if isinstance(existing, dict) else {"internal_retry": False}
        if signature in jobs and not isinstance(existing, dict):
            job["task_id"] = existing

        def set_inflight(inflight, sig=signature, cur_job=job):
            # При потере ответа журнал блокирует повторную платную отправку.
            jobs[sig] = {**cur_job, "task_id": None} if inflight else cur_job
            save_job()

        while True:
            try:
                if "task_id" not in job:
                    task_id = create_task(key, item["name"], payload, set_inflight)
                    job = {**job, "task_id": task_id, "created_at": time.time()}
                    jobs[signature] = job
                    save_job()
                task_id = job["task_id"]
                if not task_id:
                    raise ValueError("Результат отправки неизвестен. Проверьте задание в журнале Kie.ai перед повтором")
                created_at = float(job.get("created_at") or time.time())
                remaining = max(0, POLL_TIMEOUT - (time.time() - created_at))
                print(
                    f"[Kie.ai] {item['name']}: ожидается {kind_label} (попытка {attempt_idx} из {len(variants)})",
                    flush=True,
                )
                url = result_url(key, task_id, timeout=remaining)
                raw = gif.with_suffix(".download")
                download(url, raw)
                _materialize_downloaded_media(raw, gif, item["aspect"], bool(input_urls), is_image)
                if attempt_idx > 1:
                    print(f"[Kie.ai] {item['name']}: {kind_label} получен(а) после модификации промпта (попытка {attempt_idx})", flush=True)
                return list(jobs.keys())
            except (KieError, KieTaskError) as err:
                if err.auth_or_balance:
                    raise
                jobs.pop(signature, None)
                save_job()
                last_error = err
                if getattr(err, "policy_blocked", False):
                    if attempt_idx == 1 and subject_sanitized and not policy_retried and attempt_idx < len(variants):
                        policy_retried = True
                        print(
                            f"[Kie.ai] {item['name']}: отклонено модерацией/авторским правом ({err}). Пробуем смягчённую формулировку...",
                            flush=True,
                        )
                        break
                    raise KieFallbackError(f"Отклонено модерацией/авторским правом (Fail-Fast): {err}") from None
                if attempt_idx < len(variants):
                    print(
                        f"[Kie.ai] {item['name']}: ошибка генерации ({err}). Модифицируем промпт и пробуем снова...",
                        flush=True,
                    )
                break
            except (ValueError, OSError) as err:
                jobs.pop(signature, None)
                save_job()
                last_error = err
                if attempt_idx < len(variants):
                    print(
                        f"[Kie.ai] {item['name']}: некорректный результат ({err}). Модифицируем промпт и пробуем снова...",
                        flush=True,
                    )
                break

    raise KieFallbackError(f"Не удалось сгенерировать за {len(variants)} попытки(ок): {last_error}")


def generate(slug, build, assets, name=None, prompt=None, refs=None):
    if gif_mode() != "kie":
        raise ValueError("Выберите «Автоматический · Kie.ai API» в настройках GIF студии")
    key = env_value("KIE_API_KEY")
    if not key:
        raise ValueError("Укажите ключ Kie.ai (KIE_API_KEY) в настройках GIF студии")
    if prompt is not None and (not name or not prompt.strip()):
        raise ValueError("Для --prompt укажите непустое описание и имя в --regenerate")
    if refs and not name:
        raise ValueError("Флаг --ref используется вместе с --regenerate <имя-GIF>")
    from studio_workflow import workflow
    if not workflow(slug, build)["approved"]["voice"]:
        raise ValueError("Сначала утвердите озвучку выпуска")

    info = details(slug, build)
    if not name and (not info["ready"] or info["issue"]):
        raise ValueError(info["issue"] or "Сначала подготовьте сцены и промпты")
    source = plan_path(build)
    workdir = build / ".kie-gifs"
    workdir.mkdir(exist_ok=True)
    media = assets / "gifs"
    if build == assets:
        media = build / ("public/gifs" if info["format"] == "explainer" else "assets/gifs")

    with (assets / ".gif-import.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            raise ValueError("Дождитесь текущей генерации GIF для этого выпуска") from None
        missing = details(slug, build)["missing"]
        from studio_activity import track
        with track(slug, build, "gif", open_studio=False) as progress:
            _generate(key, source, build, assets, media, missing, workdir, name, prompt, refs, progress, slug=slug)
        try:
            credits = request(key, "chat/credit")
            print(f"[Kie.ai] Остаток: {balance_summary(credits)['summary']}", flush=True)
        except Exception:
            pass


def _sync_fallback_files(build, fallback_prompts, fallback, manual, items):
    fallback_file = build / ".gif-manual-fallback.json"
    sections = ["# Вставки для ручной генерации"]
    for card_name in sorted(manual & items.keys()):
        ext = "png" if items[card_name].get("type") == "image" else "gif"
        sections.append(f"## {card_name}.{ext}\n\n```text\n{items[card_name]['prompt']}\n```")
    if len(sections) > 1:
        fallback_prompts.parent.mkdir(parents=True, exist_ok=True)
        atomic_write(fallback_prompts, "\n\n".join(sections) + "\n")
    else:
        fallback_prompts.unlink(missing_ok=True)
    if fallback:
        atomic_write(fallback_file, json.dumps(fallback, indent=2, ensure_ascii=False) + "\n")
    else:
        fallback_file.unlink(missing_ok=True)


def _generate(key, source, build, assets, media, missing, workdir, name, prompt, refs, progress, slug=None):
    slug = slug or (build.parent.parent.name if build.name == "build" and build.parent.name == "assets" else build.name)
    original_plan = source.read_text()
    plan = json.loads(original_plan)
    cards = [card for screen in plan["screens"] for card in screen["cards"] if card.get("type") in ("gif", "image")]
    from sync_design_system import style_for_build
    style = style_for_build(build)
    fallback = load_gif_fallback(build)
    manual = {card["name"] for card in cards if card["name"] in missing
              and fallback.get(card["name"]) == gif_signature(card, style)}
    targets = {name} if name else set(missing) - manual
    selected = {card["name"]: card for card in cards if card["name"] in targets}
    existing_cards = {card["name"]: gif_signature(card, style) for card in cards if card["name"] not in missing}

    if name and name not in selected:
        raise ValueError(f"В плане нет визуальной вставки «{name}»")
    for card in cards:
        if card["name"] not in selected:
            continue
        if prompt is not None:
            card["prompt"] = prompt.strip()
        if refs and card["name"] == name:
            card["refs"] = list(refs)
        card.pop("reuse_confirmed", None)
        if card.get("type") == "gif":
            card["fps"] = 9
    fallback_prompts = assets / "gif-inbox/prompts-fallback.md"
    if not selected:
        if manual:
            raise ValueError(_retry_hint(slug, list(manual), fallback_prompts))
        print("Все GIF и картинки выпуска уже готовы")
        return
    done, total = 0, len(selected)
    progress(done=done, total=total, revision=bool(name))

    revised_plan = json.dumps(plan, ensure_ascii=False, indent=2) + "\n"
    with TemporaryDirectory(dir=assets, prefix=".kie-stage-") as temp:
        staging = Path(temp)
        candidate = staging / "scene-plan.json"
        candidate.write_text(revised_plan)
        listing = subprocess.run(["node", PROMPTS_TOOL, "json", candidate, assets, "", "", "", build],
                                 text=True, capture_output=True)
        if listing.returncode:
            raise ValueError(listing.stderr.strip())
        items = {item["name"]: item for item in json.loads(listing.stdout)}
        missing_prompts = selected.keys() - items.keys()
        if missing_prompts:
            raise ValueError("Добавьте промпт для вставки: " + ", ".join(sorted(missing_prompts)))

        search_dirs = (assets, build, build.parent, build.parent.parent, ROOT_DIR)
        card_input_urls = {}
        for card_name, card in selected.items():
            raw_refs = card.get("refs") or card.get("ref") or card.get("input_urls")
            if raw_refs:
                card_input_urls[card_name] = resolve_input_urls(key, raw_refs, search_dirs)

        failures = []
        succeeded = set()
        fallback_changed = False
        with ThreadPoolExecutor(max_workers=12) as pool:
            futures = {}
            for card_name in selected:
                ext = "png" if selected[card_name].get("type") == "image" else "gif"
                media_file = staging / f"{card_name}.{ext}"
                job = workdir / f"{card_name}.json"
                future = pool.submit(fetch_gif, key, items[card_name], job, media_file, card_input_urls.get(card_name))
                futures[future] = card_name
            for future in as_completed(futures):
                card_name = futures[future]
                ext = "png" if selected[card_name].get("type") == "image" else "gif"
                try:
                    signatures = future.result()
                    publish_gif(staging / f"{card_name}.{ext}", media, build / "studio-materials.json",
                                selected[card_name], source, original_plan, revised_plan, existing_cards)
                    original_plan = revised_plan
                    if card_name in manual or card_name in fallback:
                        fallback_changed = True
                    manual.discard(card_name)
                    fallback.pop(card_name, None)
                    succeeded.add(card_name)
                    job = workdir / f"{card_name}.json"
                    jobs = json.loads(job.read_text()) if job.is_file() else {}
                    for sig in signatures:
                        jobs.pop(sig, None)
                    atomic_write(job, json.dumps(jobs))
                    done += 1
                    progress(done=done, total=total, revision=bool(name))
                    strip_path = media / card_name / "preview_strip.jpg"
                    strip_info = f" -> превью: {strip_path}" if (name and strip_path.is_file()) else ""
                    tag = "Картинка" if ext == "png" else "GIF"
                    print(f"[{tag}] Готово: {card_name}.{ext}{strip_info}", flush=True)
                except KieFallbackError as err:
                    short_p = str(selected[card_name].get("prompt") or "")[:140]
                    failures.append(f"{card_name}: {err} | промпт: {short_p}")
                    if card_name in missing:
                        manual.add(card_name)
                        fallback[card_name] = gif_signature(selected[card_name], style)
                        fallback_changed = True
                except (ValueError, OSError) as err:
                    failures.append(f"{card_name}: {err}")

        if fallback_changed or (succeeded and fallback):
            _sync_fallback_files(build, fallback_prompts, fallback, manual, items)

    if succeeded:
        sheet_path = build_gif_review_sheet(
            media,
            [c["name"] for c in cards if c.get("name")],
            assets / "gif_review_sheet.jpg",
        )
        if sheet_path and not name:
            print(f"[GIF] Открой 1 общий лист вместо {len(succeeded)} файлов: {sheet_path}", flush=True)
        elif sheet_path:
            print(f"[GIF] Обновлён общий лист: {sheet_path}", flush=True)
        else:
            print("[GIF] Проверь превью GIF глазами перед ./reel render.", flush=True)
    if name and not failures:
        subprocess.run(["node", PROMPTS_TOOL, "write", source, assets, "", "", "", build], check=True)
    waiting_manual = manual & {name} if name else manual
    if waiting_manual:
        failures.append(_retry_hint(slug, list(waiting_manual), fallback_prompts))
    if failures:
        raise ValueError("\n".join(failures))
