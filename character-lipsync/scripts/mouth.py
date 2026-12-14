"""2D cartoon mouth-opening warp for a single static character image.

open_mouth(img_rgba, lips, h) -> RGBA numpy array with the mouth opened by h pixels.

lips = ((x0, y0), (x1, y1)): left and right CORNERS of the dark line between the lips,
in source-image pixels. Everything else is derived from the lip width, so the same
code works for any resolution.

How it works:
 1. Displacement warp: pixels BELOW the lip line (lower lip, chin, beard) slide down by
    up to h px. The shift is 1.0 right under the line, fades to 0 about 0.95 lip-widths
    below, and fades sideways with a cosine window, so the jaw drops softly and the
    mouth corners stay pinned.
 2. A dark cavity (lens shape) is painted between the upper lip line and the shifted
    lower lip, then a tongue (lower half-ellipse), an upper-teeth strip, and a dark
    outline in the character's line-art colour.
"""
import numpy as np
import cv2

CAVITY = (58, 22, 26)      # mouth interior (dark maroon)
TONGUE = (196, 92, 92)
TEETH = (248, 244, 236)
OUTLINE = (25, 12, 12)


def open_mouth(img, lips, h, curve=None, cavity=CAVITY, tongue=TONGUE, teeth=TEETH, outline=OUTLINE, *, cavity_span=1.0, tongue_visible=True):
    if h < 1:
        return img
    (x0, y0), (x1, y1) = sorted(lips, key=lambda p: p[0])
    W = float(x1 - x0)
    if W <= 1:
        return img
    if cavity_span < 1:
        inset = W * (1 - cavity_span) / 2
        slope = (y1 - y0) / W
        x0, y0 = x0 + inset, y0 + inset * slope
        x1, y1 = x1 - inset, y1 - inset * slope
        W = x1 - x0
    k = W / 145.0                      # all constants were tuned on a 145 px wide mouth
    cx = (x0 + x1) / 2.0
    slope = (y1 - y0) / W
    # линия губ на cartoon-иллюстрациях изогнута: y = c0 + c1*dx + c2*dx^2
    c0, c1, c2 = curve if curve is not None else ((y0 + y1) / 2.0, slope, 0.0)

    probe_dx = np.linspace(-W / 2.0, W / 2.0, 9)
    probe_y = c0 + c1 * probe_dx + c2 * probe_dx * probe_dx
    y_min_lip = float(min(y0, y1, probe_y.min()))
    y_max_lip = float(max(y0, y1, probe_y.max()))

    # work only on a window around the mouth (fast)
    X0 = int(max(0, x0 - 40 * k)); X1 = int(min(img.shape[1], x1 + 40 * k))
    Y0 = int(max(0, y_min_lip - 35 * k)); Y1 = int(min(img.shape[0], y_max_lip + max(160 * k, 150 * k + h)))
    if X1 <= X0 or Y1 <= Y0:
        return img
    sub = img[Y0:Y1, X0:X1].copy()
    hh, ww = sub.shape[:2]

    xs, ys = np.meshgrid(np.arange(ww, dtype=np.float32) + X0, np.arange(hh, dtype=np.float32) + Y0)
    dxs = xs - cx
    yl = c0 + c1 * dxs + c2 * dxs * dxs                 # lip line y at each column
    u = (xs - cx) / (W / 2.0)                           # -1..1 across the mouth
    # Half-cosine taper reaching exact 0 at u = +-1 keeps corners pinned and prevents split-lip pockets.
    wx = np.clip(np.cos(np.clip(u, -1.0, 1.0) * np.pi / 2.0), 0.0, 1.0)
    v = ys - yl                                         # distance below the lip line
    near, fall = 25 * k, 115 * k
    wy = np.where(v < 0, 0, np.where(v < near, 1, np.clip(1 - (v - near) / fall, 0, 1)))
    wy = wy * wy * (3 - 2 * wy)                         # smoothstep
    dy = h * wx * wy
    out = cv2.remap(sub, xs - X0, (ys - dy) - Y0, cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)

    # cavity polygon spans full [x0, x1] so fill and outline meet at zero height right at the corners
    xxs = np.linspace(x0, x1, 48)
    uus = (xxs - cx) / (W / 2.0)
    ws = np.clip(np.cos(np.clip(uus, -1.0, 1.0) * np.pi / 2.0), 0.0, 1.0)
    ws[0] = 0.0
    ws[-1] = 0.0
    top, bot = [], []
    for xx, w in zip(xxs, ws):
        ddx = xx - cx
        yy = c0 + c1 * ddx + c2 * ddx * ddx
        top.append((xx - X0, yy - Y0 - 0.16 * h * w))
        bot.append((xx - X0, yy - Y0 + 0.96 * h * w))
    poly = np.array(top + bot[-2:0:-1], np.float32)
    P = lambda p: np.round(p * 4).astype(np.int32)     # sub-pixel (shift=2)

    mask = np.zeros((hh, ww), np.uint8)
    cv2.fillPoly(mask, [P(poly)], 255, cv2.LINE_AA, shift=2)
    tmask = np.zeros((hh, ww), np.uint8)
    tc = (int(cx - X0), int(c0 - Y0 + h * 0.92))
    cv2.ellipse(tmask, tc, (max(1, int(W * 0.27)), max(2, int(h * 0.38))), float(np.degrees(np.arctan(c1))),
                180, 360, 255, -1, cv2.LINE_AA)
    temask = np.zeros((hh, ww), np.uint8)
    teeth_idx = np.where(np.abs(uus) <= 0.60)[0]
    if len(teeth_idx) >= 2:
        i0, i1 = int(teeth_idx[0]), int(teeth_idx[-1]) + 1
        tp = np.array(top[i0:i1], np.float32)
        bp = tp.copy()
        bp[:, 1] += min(h * 0.28, 9 * k)
        cv2.fillPoly(temask, [P(np.concatenate([tp, bp[::-1]]))], 255, cv2.LINE_AA, shift=2)
    olmask = np.zeros((hh, ww), np.uint8)
    cv2.polylines(olmask, [P(poly)], True, 255, max(2, int(round(3 * k))), cv2.LINE_AA, shift=2)

    out = out.astype(np.float32)
    m = mask.astype(np.float32) / 255
    def paint(alpha, col):
        out[..., :3] = out[..., :3] * (1 - alpha[..., None]) + np.array(col, np.float32) * alpha[..., None]
    paint(m, cavity)
    if tongue_visible:
        paint(tmask / 255.0 * m, tongue)
    paint(temask / 255.0 * m, teeth)
    paint(olmask / 255.0 * 0.85, outline)
    res = img.copy()
    res[Y0:Y1, X0:X1] = np.clip(out, 0, 255).astype(np.uint8)
    return res
