"""Builds the Android loading-screen images from public/logo.png.

  python scripts/make_splash.py <path to Inter ExtraBold .ttf>

Writes:
  res/drawable*/splash.png                full screen (older Android): dark green, logo, big bold wordmark
  res/drawable*/splash_icon.png           Android 12+ splash icon (logo, sized for the system's circle)
  res/drawable*/splash_branding.png       Android 12+ bottom branding: "PawFleet" in Inter ExtraBold
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = Path(__file__).resolve().parent.parent
RES = ROOT / 'android/app/src/main/res'
BG = (27, 67, 50)  # #1B4332
FONT = sys.argv[1]


def logo_cutout() -> Image.Image:
    """The green rounded square from logo.png on a transparent background."""
    im = Image.open(ROOT / 'public/logo.png').convert('RGB')
    w, h = im.size
    px = im.load()
    xs, ys = [], []
    for y in range(0, h, 2):
        for x in range(0, w, 2):
            r, g, b = px[x, y]
            if g > r + 40 and g > b + 20:
                xs.append(x)
                ys.append(y)
    box = (min(xs), min(ys), max(xs) + 1, max(ys) + 1)
    sq = im.crop(box)
    side = min(sq.size)
    sq = sq.resize((side, side), Image.LANCZOS)
    # rounded-square mask, drawn large then shrunk for smooth edges
    big = side * 4
    m = Image.new('L', (big, big), 0)
    ImageDraw.Draw(m).rounded_rectangle((int(big * 0.015),) * 2 + (big - int(big * 0.015),) * 2, radius=int(big * 0.21), fill=255)
    m = m.resize((side, side), Image.LANCZOS)
    out = sq.convert('RGBA')
    out.putalpha(m)
    return out


LOGO = logo_cutout()


def wordmark(height_px: int) -> Image.Image:
    """'PawFleet' in white Inter ExtraBold, tight tracking like the in-app logo, cropped to the ink."""
    font = ImageFont.truetype(FONT, height_px)
    tmp = Image.new('RGBA', (height_px * 8, height_px * 2), (0, 0, 0, 0))
    d = ImageDraw.Draw(tmp)
    x = 0
    for ch in 'PawFleet':
        d.text((x, height_px // 4), ch, font=font, fill=(255, 255, 255, 255))
        x += d.textlength(ch, font=font) - height_px * 0.025  # tracking-tight
    return tmp.crop(tmp.getbbox())


def full_splash(w: int, h: int) -> Image.Image:
    img = Image.new('RGB', (w, h), BG)
    # soft lighter glow behind the logo
    glow = Image.new('L', (w, h), 0)
    s = min(w, h)
    cx, cy = w // 2, int(h * 0.44)
    ImageDraw.Draw(glow).ellipse((cx - s * 0.45, cy - s * 0.45, cx + s * 0.45, cy + s * 0.45), fill=70)
    glow = glow.filter(ImageFilter.GaussianBlur(s * 0.12))
    img.paste(Image.new('RGB', (w, h), (43, 138, 80)), (0, 0), glow)

    logo_side = int(s * 0.30)
    logo = LOGO.resize((logo_side, logo_side), Image.LANCZOS)
    word = wordmark(int(s * 0.115))
    gap = int(s * 0.06)
    total = logo_side + gap + word.height
    top = int(h * 0.46 - total / 2)
    img.paste(logo, ((w - logo_side) // 2, top), logo)
    img.paste(word, ((w - word.width) // 2, top + logo_side + gap), word)
    return img


def splash_icon(px: int) -> Image.Image:
    """Android 12+: 288dp canvas, content must fit the 192dp circle, so a rounded square of ~132dp."""
    canvas = Image.new('RGBA', (px, px), (0, 0, 0, 0))
    side = int(px * 132 / 288)
    logo = LOGO.resize((side, side), Image.LANCZOS)
    canvas.paste(logo, ((px - side) // 2, (px - side) // 2), logo)
    return canvas


def branding(scale: float) -> Image.Image:
    """Android 12+ bottom branding image: 200 x 80 dp."""
    w, h = int(200 * scale), int(80 * scale)
    canvas = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    word = wordmark(int(h * 0.62))
    if word.width > w * 0.96:
        word = word.resize((int(w * 0.96), int(word.height * w * 0.96 / word.width)), Image.LANCZOS)
    canvas.paste(word, ((w - word.width) // 2, (h - word.height) // 2), word)
    return canvas


DENSITY = {'mdpi': 1, 'hdpi': 1.5, 'xhdpi': 2, 'xxhdpi': 3, 'xxxhdpi': 4}

for f in RES.glob('drawable*/splash.png'):
    size = Image.open(f).size
    full_splash(*size).save(f, optimize=True)
    print('splash', f.relative_to(RES), size)

for name, scale in DENSITY.items():
    d = RES / f'drawable-{name}'
    d.mkdir(exist_ok=True)
    splash_icon(int(288 * scale)).save(d / 'splash_icon.png', optimize=True)
    branding(scale).save(d / 'splash_branding.png', optimize=True)
print('icon + branding written for', ', '.join(DENSITY))

full_splash(1080, 2400).save(ROOT / 'scripts/splash_preview.png')
