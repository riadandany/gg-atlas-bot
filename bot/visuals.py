"""Premium image cards: the welcome card and the member profile card (PNG, rendered with Pillow)."""
from __future__ import annotations

import io

from functools import lru_cache
from io import BytesIO
from pathlib import Path

try:
    from PIL import Image, ImageChops, ImageDraw, ImageFilter, ImageFont, features

    PIL_OK = True
except ImportError:  # pragma: no cover - depends on the runtime
    PIL_OK = False

# Optional pure-Python shaping for Arabic on systems without libraqm (Termux, some Windows builds).
try:
    import arabic_reshaper
    from bidi.algorithm import get_display

    SHAPER_OK = True
except ImportError:
    SHAPER_OK = False

FONT_DIR = Path(__file__).resolve().parent / "assets" / "fonts"
RAQM = bool(PIL_OK and features.check("raqm"))

GOLD = (201, 168, 76)
GOLD_BRIGHT = (240, 208, 120)
CHAMPAGNE = (238, 226, 196)
IVORY = (255, 255, 255)
MUTED = (168, 160, 140)
WIDTH, HEIGHT = 1000, 360
SS = 4  # supersampling factor for smooth curves


def _has_arabic(text: str) -> bool:
    return any(
        "\u0600" <= ch <= "\u06ff" or "\u0750" <= ch <= "\u077f"
        or "\ufb50" <= ch <= "\ufdff" or "\ufe70" <= ch <= "\ufeff"
        for ch in text
    )


def _prepare(text: str) -> tuple[str, dict]:
    if not _has_arabic(text):
        return text, {}
    if RAQM:
        return text, {"direction": "rtl", "language": "ar"}
    if SHAPER_OK:
        return get_display(arabic_reshaper.reshape(text)), {}
    return text, {}


def text_width(draw, text: str, font) -> int:
    shown, options = _prepare(text)
    return int(draw.textlength(shown, font=font, **options))


def draw_text(draw, xy, text: str, font, fill) -> int:
    shown, options = _prepare(text)
    draw.text(xy, shown, font=font, fill=fill, anchor="ls", **options)
    return int(draw.textlength(shown, font=font, **options))


def clip(text: str, limit: int) -> str:
    text = text.strip()
    return text if len(text) <= limit else text[: limit - 1] + "…"


@lru_cache(maxsize=64)
def font(size: int, bold: bool = False):
    # Cairo's Arabic glyphs are crisp and expressive; Montserrat is available for Latin branding.
    name = "Cairo-Bold.ttf" if bold else "Cairo-Regular.ttf"
    fallback = "DejaVuSans-Bold.ttf" if bold else "DejaVuSans.ttf"
    for candidate in (FONT_DIR / name, FONT_DIR / fallback, name, fallback):
        try:
            return ImageFont.truetype(str(candidate), size=size)
        except OSError:
            continue
    try:
        return ImageFont.load_default(size=size)
    except TypeError:
        return ImageFont.load_default()


@lru_cache(maxsize=4)
def _backdrop(width: int, height: int):
    """Obsidian gradient with a warm gold glow in the top-right corner. Cached: it never changes."""
    base = Image.new("RGB", (width, height))
    draw = ImageDraw.Draw(base)
    for x in range(width):
        t = x / max(1, width - 1)
        draw.line((x, 0, x, height), fill=(int(9 + 11 * t), int(9 + 8 * t), int(14 + 14 * t)))
    glow = Image.new("RGB", (width, height), (0, 0, 0))
    radius = int(height * 0.95)
    cx, cy = int(width * 0.88), int(height * 0.05)
    ImageDraw.Draw(glow).ellipse((cx - radius, cy - radius, cx + radius, cy + radius), fill=(70, 55, 20))
    glow = glow.filter(ImageFilter.GaussianBlur(radius * 0.35))
    return ImageChops.add(base, glow)


def _ring(image, box, width: int, color, start: float = -90.0, end: float = 270.0) -> None:
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0
    layer = Image.new("RGBA", (w * SS, h * SS), (0, 0, 0, 0))
    ImageDraw.Draw(layer).arc((0, 0, w * SS - 1, h * SS - 1), start=start, end=end, fill=color, width=width * SS)
    image.alpha_composite(layer.resize((w, h), Image.Resampling.LANCZOS), (x0, y0))


def _avatar(image, center, diameter: int, avatar_bytes: bytes | None) -> None:
    left, top = center[0] - diameter // 2, center[1] - diameter // 2
    mask = Image.new("L", (diameter * SS, diameter * SS), 0)
    ImageDraw.Draw(mask).ellipse((0, 0, diameter * SS - 1, diameter * SS - 1), fill=255)
    mask = mask.resize((diameter, diameter), Image.Resampling.LANCZOS)
    picture = None
    if avatar_bytes:
        try:
            picture = Image.open(BytesIO(avatar_bytes)).convert("RGBA").resize(
                (diameter, diameter), Image.Resampling.LANCZOS
            )
        except Exception:
            picture = None
    if picture is None:  # no avatar: a gold silhouette on dark glass
        picture = Image.new("RGBA", (diameter, diameter), (46, 40, 28, 255))
        pdraw = ImageDraw.Draw(picture)
        pdraw.ellipse((diameter * 0.36, diameter * 0.22, diameter * 0.64, diameter * 0.50), fill=(*GOLD, 255))
        pdraw.ellipse((diameter * 0.18, diameter * 0.56, diameter * 0.82, diameter * 1.08), fill=(*GOLD, 255))
    image.paste(picture, (left, top), mask)


def _sparkle(draw, cx: float, cy: float, size: float, fill) -> None:
    s, t = size, size * 0.22
    draw.polygon(
        [(cx, cy - s), (cx + t, cy - t), (cx + s, cy), (cx + t, cy + t),
         (cx, cy + s), (cx - t, cy + t), (cx - s, cy), (cx - t, cy - t)],
        fill=fill,
    )


def _overlay():
    return Image.new("RGBA", (WIDTH, HEIGHT), (0, 0, 0, 0))


def _frame(overlay_draw) -> None:
    overlay_draw.rounded_rectangle((16, 16, WIDTH - 16, HEIGHT - 16), radius=30, outline=(*GOLD, 150), width=2)
    overlay_draw.rounded_rectangle((26, 26, WIDTH - 26, HEIGHT - 26), radius=22, outline=(*GOLD, 34), width=1)


def _encode(image) -> bytes:
    out = BytesIO()
    image.convert("RGB").save(out, format="PNG", optimize=True)
    return out.getvalue()


def render_welcome_card(name: str, guild_name: str, count: int, avatar_bytes: bytes | None,
                        background: bytes | None = None, spot: dict | None = None) -> bytes:
    image = _backdrop(WIDTH, HEIGHT).convert("RGBA")
    if background:
        try:
            picture = Image.open(io.BytesIO(background)).convert("RGBA")
            scale = max(WIDTH / picture.width, HEIGHT / picture.height)
            picture = picture.resize((max(WIDTH, round(picture.width * scale)), max(HEIGHT, round(picture.height * scale))))
            left_edge, top = (picture.width - WIDTH) // 2, (picture.height - HEIGHT) // 2
            image = picture.crop((left_edge, top, left_edge + WIDTH, top + HEIGHT))
        except OSError:
            pass
    center, size = (190, 180), 172
    if spot:
        center = (WIDTH * spot["x"] // 100, HEIGHT * spot["y"] // 100)
        size = HEIGHT * spot["size"] // 100
    outer, inner = size // 2 + 18, size // 2 + 10
    _ring(image, (center[0] - outer, center[1] - outer, center[0] + outer, center[1] + outer), 2, (*GOLD, 110))
    _ring(image, (center[0] - inner, center[1] - inner, center[0] + inner, center[1] + inner), 5, (*GOLD_BRIGHT, 235))
    _avatar(image, center, size, avatar_bytes)
    if spot and not spot.get("text", True):
        return _encode(image)

    # Translucent shapes go on their own layer: Pillow would overwrite alpha on an RGBA canvas.
    overlay = _overlay()
    od = ImageDraw.Draw(overlay)
    _frame(od)
    left = 360
    od.line((left, 270, WIDTH - 70, 270), fill=(*GOLD, 90), width=2)
    badge_text = f"عضو رقم {count:,}"
    badge_font = font(23, True)
    badge_width = text_width(od, badge_text, badge_font) + 44
    od.rounded_rectangle((left, 292, left + badge_width, 340), radius=24, fill=(*GOLD, 58), outline=(*GOLD, 180), width=2)
    image.alpha_composite(overlay)

    draw = ImageDraw.Draw(image)
    draw_text(draw, (left, 122), "أهلاً بك في", font(27, True), (*GOLD_BRIGHT, 255))
    draw_text(draw, (left, 196), clip(name or "عضو جديد", 22), font(60, True), (*IVORY, 255))
    draw_text(draw, (left, 244), clip(guild_name, 34), font(27), (*CHAMPAGNE, 255))
    draw_text(draw, (left + 22, 323), badge_text, badge_font, (*GOLD_BRIGHT, 255))
    for sx, sy, ss in ((905, 74, 14), (948, 120, 8), (860, 38, 6)):
        _sparkle(draw, sx, sy, ss, (*GOLD_BRIGHT, 255))
    return _encode(image)


def render_profile_card(
    *,
    name: str,
    rank: int,
    level: int,
    total_xp: int,
    into_level: int,
    needed: int,
    balance: int,
    bank: int,
    avatar_bytes: bytes | None,
) -> bytes:
    image = _backdrop(WIDTH, HEIGHT).convert("RGBA")
    center = (190, 160)
    progress = min(1.0, max(0.0, into_level / needed)) if needed > 0 else 0.0
    ring_box = (center[0] - 104, center[1] - 104, center[0] + 104, center[1] + 104)
    _ring(image, ring_box, 12, (*GOLD, 45))
    if progress > 0:
        _ring(image, ring_box, 12, (*GOLD_BRIGHT, 255), start=-90.0, end=-90.0 + 360.0 * progress)
    _avatar(image, center, 180, avatar_bytes)

    left = 370
    card_w, gap = 180, 14
    bar_x0, bar_x1, bar_y0, bar_y1 = left, WIDTH - 62, 280, 296
    overlay = _overlay()
    od = ImageDraw.Draw(overlay)
    _frame(od)
    for index in range(3):
        x0 = left + index * (card_w + gap)
        od.rounded_rectangle((x0, 174, x0 + card_w, 254), radius=18, fill=(255, 255, 255, 20), outline=(*GOLD, 85), width=1)
    od.rounded_rectangle((bar_x0, bar_y0, bar_x1, bar_y1), radius=9, fill=(255, 255, 255, 34))
    image.alpha_composite(overlay)

    draw = ImageDraw.Draw(image)
    level_text = f"المستوى {level}"
    level_font = font(24, True)
    pill = text_width(draw, level_text, level_font) + 40
    pill_left = center[0] - pill // 2
    draw.rounded_rectangle((pill_left, 292, pill_left + pill, 332), radius=20, fill=(*GOLD, 255))
    draw_text(draw, (pill_left + 20, 321), level_text, level_font, (20, 16, 8, 255))

    draw_text(draw, (left, 110), clip(name, 20), font(50, True), (*IVORY, 255))
    draw_text(draw, (left, 150), f"المركز #{rank} في السيرفر", font(24), (*CHAMPAGNE, 255))
    stats = (("الخبرة الكلية", f"{total_xp:,}"), ("المحفظة", f"{balance:,}"), ("البنك", f"{bank:,}"))
    for index, (label, value) in enumerate(stats):
        x0 = left + index * (card_w + gap)
        draw_text(draw, (x0 + 18, 204), label, font(19), (*MUTED, 255))
        draw_text(draw, (x0 + 18, 240), value, font(30, True), (*GOLD_BRIGHT, 255))

    filled = int((bar_x1 - bar_x0) * progress)
    if filled > 18:
        draw.rounded_rectangle((bar_x0, bar_y0, bar_x0 + filled, bar_y1), radius=9, fill=(*GOLD_BRIGHT, 255))
    draw_text(draw, (left, 332), f"{into_level:,} / {needed:,} XP", font(19), (*MUTED, 255))
    next_text = f"المستوى التالي {level + 1}"
    next_font = font(19, True)
    draw_text(draw, (bar_x1 - text_width(draw, next_text, next_font), 332), next_text, next_font, (*CHAMPAGNE, 255))
    return _encode(image)
