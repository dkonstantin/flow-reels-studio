"""Find lip landmarks locally and produce pose-specific mouth frames."""
import base64
import hashlib
import io
import json
from pathlib import Path
from urllib.request import urlopen

import numpy as np
from PIL import Image, ImageDraw

from mouth import open_mouth

MODEL_URL = ("https://storage.googleapis.com/mediapipe-models/face_landmarker/"
             "face_landmarker/float16/1/face_landmarker.task")
MODEL_SHA = "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff"
VERSION = "face-landmarker-2"
VISEMES = {"rounded": (0.18, 0.33), "wide": (0.13, 0.49), "teeth": (0.08, 0.43)}
INNER_LIP = (78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308,
             324, 318, 402, 317, 14, 87, 178, 88, 95)


def model_bytes(cache):
    path = cache / "face_landmarker.task"
    raw = path.read_bytes() if path.is_file() else b""
    if hashlib.sha256(raw).hexdigest() != MODEL_SHA:
        from tempfile import NamedTemporaryFile

        with urlopen(MODEL_URL, timeout=30) as source:
            raw = source.read(5 * 1024 * 1024)
        if hashlib.sha256(raw).hexdigest() != MODEL_SHA:
            raise ValueError("Не удалось проверить модель калибровки губ")
        cache.mkdir(parents=True, exist_ok=True)
        with NamedTemporaryFile(dir=cache, delete=False) as tmp:
            temp = Path(tmp.name)
            tmp.write(raw)
        try:
            temp.replace(path)
        finally:
            temp.unlink(missing_ok=True)
    return raw


def locate(image, cache):
    try:
        import mediapipe as mp
    except ImportError as error:
        raise ValueError("Для автокалибровки установите mediapipe через setup.sh") from error

    options = mp.tasks.vision.FaceLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_buffer=model_bytes(cache)),
        num_faces=2, min_face_detection_confidence=0.4,
    )
    with mp.tasks.vision.FaceLandmarker.create_from_options(options) as model:
        size = image.size
        crops = [(0, 0, *size), (0, 0, size[0], int(size[1] * .74))]
        for box in crops:
            crop = image.crop(box)
            for color in ("#d7d7d7", "#f7f2ed"):
                rgb = Image.new("RGB", crop.size, color)
                rgb.paste(crop, mask=crop.getchannel("A"))
                result = model.detect(mp.Image(image_format=mp.ImageFormat.SRGB,
                                               data=np.asarray(rgb)))
                if len(result.face_landmarks) != 1:
                    continue
                mesh = result.face_landmarks[0]
                outline = [(mesh[i].x * crop.width, mesh[i].y * crop.height) for i in INNER_LIP]
                lips = sorted([outline[0], outline[10]])
                span = lips[1][0] - lips[0][0]
                if 12 <= span <= image.width * .55 and all(
                    0 <= x < size[0] and 0 <= y < size[1] and image.getpixel((int(x), int(y)))[3] > 220
                    for x, y in outline
                ):
                    center = sum(x for x, _ in lips) / 2
                    x, y = np.array(outline).T
                    coefficients = np.polyfit(x - center, y, 2)
                    return lips, coefficients[::-1].tolist(), outline
    raise ValueError("Не удалось уверенно найти губы. Нужна одна поза с крупным лицом и сомкнутыми видимыми губами.")


def params_from_locate(width, height, lips, curve):
    (x0, y0), (x1, y1) = lips
    y_mid = (y0 + y1) / 2.0
    bend_px = float(curve[0]) - y_mid
    return {
        "left": [round(float(x0) / width, 5), round(float(y0) / height, 5)],
        "right": [round(float(x1) / width, 5), round(float(y1) / height, 5)],
        "bend": round(max(-0.15, min(0.15, bend_px / width)), 5),
        "opening": 1.0,
    }


def detect_pose_lips(image, cache):
    try:
        lips, curve, _ = locate(image, cache)
        return {
            "detected": True,
            "params": params_from_locate(image.width, image.height, lips, curve),
            "width": image.width,
            "height": image.height,
        }
    except ValueError:
        return {
            "detected": False,
            "params": {
                "left": [0.43, 0.36],
                "right": [0.57, 0.36],
                "bend": 0.0,
                "opening": 1.0,
            },
            "width": image.width,
            "height": image.height,
        }


def lips_and_curve_from_params(width, height, params):
    if not isinstance(params, dict):
        raise ValueError("Укажите параметры рта")
    raw_left = params.get("left")
    raw_right = params.get("right")
    if (not isinstance(raw_left, (list, tuple)) or len(raw_left) != 2
            or not isinstance(raw_right, (list, tuple)) or len(raw_right) != 2):
        raise ValueError("Укажите оба уголка рта")
    pts = []
    for point in (raw_left, raw_right):
        if not all(isinstance(n, (int, float)) and 0.0 <= float(n) < 1.0 for n in point):
            raise ValueError("Точки рта должны находиться на портрете")
        pts.append((float(point[0]) * (width - 1), float(point[1]) * (height - 1)))
    pts.sort(key=lambda item: item[0])
    (x0, y0), (x1, y1) = pts
    span = x1 - x0
    if span < 8:
        raise ValueError("Укажите левый и правый уголки рта дальше друг от друга")
    bend_norm = params.get("bend", 0.0)
    opening_val = params.get("opening", 1.0)
    if type(bend_norm) not in (int, float) or not -0.15 <= float(bend_norm) <= 0.15:
        raise ValueError("Проверьте изгиб линии губ")
    if type(opening_val) not in (int, float) or not 0.5 <= float(opening_val) <= 1.5:
        raise ValueError("Проверьте коэффициент раскрытия рта")
    bend_px = float(bend_norm) * width
    y_mid = (y0 + y1) / 2.0
    c0 = y_mid + bend_px
    c1 = (y1 - y0) / span
    c2 = -bend_px / ((span / 2.0) ** 2)
    return pts, [c0, c1, c2], float(opening_val)


def _render_mouth_frames(image, lips, curve, opening, dest, calibration_meta, *, outline=None):
    pixels = np.asarray(image)
    width = lips[1][0] - lips[0][0]
    image.save(dest / "mouth_0.png")
    for level in range(1, 9):
        frame = open_mouth(pixels, lips, width * .17 * opening * level / 8, curve)
        Image.fromarray(frame).save(dest / f"mouth_{level}.png")
    for shape, (height, v_scale) in VISEMES.items():
        for level in range(1, 4):
            frame = open_mouth(
                pixels, lips, width * height * v_scale * opening * level / 3, curve,
                cavity_span=v_scale * 2, tongue_visible=shape != "teeth",
            )
            Image.fromarray(frame).save(dest / f"viseme_{shape}_{level}.png")

    (dest / "calibration.json").write_text(json.dumps(calibration_meta, indent=2))
    sheet = Image.new("RGB", (800, 145), "#252932")
    draw = ImageDraw.Draw(sheet)
    if outline:
        y_min = min(y for _, y in outline)
        y_max = max(y for _, y in outline)
    else:
        y_min = min(lips[0][1], lips[1][1], curve[0])
        y_max = max(lips[0][1], lips[1][1], curve[0])
    box = (
        max(0, int(lips[0][0] - width / 2)),
        max(0, int(y_min - width / 2)),
        min(image.width, int(lips[1][0] + width / 2)),
        min(image.height, int(y_max + width * .65)),
    )
    for i, (name, file) in enumerate(
        [("Closed", "mouth_0.png"), ("Open", "mouth_7.png")]
        + [(shape.title(), f"viseme_{shape}_3.png") for shape in VISEMES]
    ):
        with Image.open(dest / file) as frame:
            tile = frame.crop(box)
            tile.thumbnail((150, 105))
            sheet.paste(tile, (i * 160 + (160 - tile.width) // 2, 12), tile)
        draw.text((i * 160 + 12, 122), name, fill="white")
    sheet.save(dest / "calibration.jpg", quality=93)


def render_calibration(image, dest, cache, adjustment):
    lips, curve, outline = locate(image, cache)
    offset_x, offset_y = adjustment["offset"]
    scale = adjustment["opening"]
    shift_x, shift_y = offset_x * image.width, offset_y * image.height
    lips = [(x + shift_x, y + shift_y) for x, y in lips]
    outline = [(x + shift_x, y + shift_y) for x, y in outline]
    curve[0] += shift_y
    if not all(0 <= x < image.width and 0 <= y < image.height and image.getpixel((int(x), int(y)))[3] > 220
               for x, y in outline):
        raise ValueError("Поправка смещает губы за границы лица")
    meta = {"model": VERSION, "corners": lips, "curve": curve, "outline": outline, "adjustment": adjustment}
    _render_mouth_frames(image, lips, curve, scale, dest, meta, outline=outline)


def render_calibration_from_params(image, dest, params):
    lips, curve, opening = lips_and_curve_from_params(image.width, image.height, params)
    meta = {"model": "manual-2", "corners": lips, "curve": curve, "params": params}
    _render_mouth_frames(image, lips, curve, opening, dest, meta)


def _rgba_to_data_url(arr):
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, format="PNG")
    return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")


def render_test_preview(image, params):
    lips, curve, opening = lips_and_curve_from_params(image.width, image.height, params)
    (x0, y0), (x1, y1) = lips
    width = x1 - x0
    bx0 = max(0, int(round(x0 - width * 0.78)))
    bx1 = min(image.width, int(round(x1 + width * 0.78)))
    by0 = max(0, int(round(min(y0, y1, curve[0]) - width * 0.68)))
    by1 = min(image.height, int(round(max(y0, y1, curve[0]) + width * 1.48 * max(1.0, opening))))

    crop_img = image.crop((bx0, by0, bx1, by1))
    pixels = np.asarray(crop_img)
    local_lips = [(x0 - bx0, y0 - by0), (x1 - bx0, y1 - by0)]
    local_curve = [curve[0] - by0, curve[1], curve[2]]

    frames = [_rgba_to_data_url(pixels)]
    for level in range(1, 9):
        frame = open_mouth(pixels, local_lips, width * .17 * opening * level / 8, local_curve)
        frames.append(_rgba_to_data_url(frame))

    visemes = {}
    for shape, (height, v_scale) in VISEMES.items():
        frame = open_mouth(
            pixels, local_lips, width * height * v_scale * opening, local_curve,
            cavity_span=v_scale * 2, tongue_visible=shape != "teeth",
        )
        visemes[shape] = _rgba_to_data_url(frame)

    return {
        "cropBox": {
            "x": bx0,
            "y": by0,
            "w": bx1 - bx0,
            "h": by1 - by0,
            "imgW": image.width,
            "imgH": image.height,
        },
        "frames": frames,
        "visemes": visemes,
    }
