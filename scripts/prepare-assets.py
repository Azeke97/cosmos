"""Готовит текстуры для сайта из исходников в assets-src/ (они не входят в репозиторий).

Исходники и лицензии (все CC BY 4.0):
  Solar System Scope, solarsystemscope.com/textures: карты планет, Луны, Солнца, кольца Сатурна, Млечный Путь
  ESA/Webb, NASA & CSA, STScI: weic2205a (Туманность Киля), weic2212a (Тарантул)
  NASA, ESA, the Hubble Heritage Team (STScI/AURA), A. Nota (ESA/STScI), Westerlund 2 Science Team: heic1509a

Запуск: python3 scripts/prepare-assets.py   → public/tex/*.webp
"""
from pathlib import Path
from PIL import Image, ImageFilter, ImageChops

Image.MAX_IMAGE_PIXELS = None
ROOT = Path(__file__).resolve().parent.parent
SRC, OUT = ROOT / 'assets-src', ROOT / 'public' / 'tex'
OUT.mkdir(parents=True, exist_ok=True)


def load(name, max_side):
    im = Image.open(SRC / name)
    im.draft('RGB', (max_side, max_side))  # быстрое уменьшение JPEG при чтении
    return im.convert('RGB')


def save(im, name, q=86):
    im.save(OUT / name, 'WEBP', quality=q, method=6)
    print(f'{name:22s} {im.width}x{im.height}  {(OUT / name).stat().st_size / 1024:7.0f} KB')


def fit(im, w, h):
    return im.resize((w, h), Image.LANCZOS)


# --- карты поверхностей: 2048x1024 хватает, запекание всё равно идёт в 2048
maps = {
    'earth_day': '8k_earth_daymap.jpg', 'earth_night': '8k_earth_nightmap.jpg', 'earth_clouds': '8k_earth_clouds.jpg',
    'mars': '8k_mars.jpg', 'venus': '8k_venus_surface.jpg', 'jupiter': '8k_jupiter.jpg', 'saturn': '8k_saturn.jpg',
    'moon': '8k_moon.jpg',
}
for out, src in maps.items():
    save(fit(load(src, 2048), 2048, 1024), f'{out}.webp', 88)
for name in ['ceres', 'eris', 'haumea', 'makemake']:
    save(fit(load(f'2k_{name}_fictional.jpg', 1024), 1024, 512), f'{name}.webp', 86)

# --- кольцо: изображение одинаково по высоте, это профиль по радиусу
ring = Image.open(SRC / '8k_saturn_ring_alpha.png').convert('RGBA').resize((2048, 1), Image.BOX).resize((2048, 4), Image.NEAREST)
ring.save(OUT / 'saturn_ring.png', optimize=True)
print(f'saturn_ring.png        2048x4  {(OUT / "saturn_ring.png").stat().st_size / 1024:7.0f} KB')

# --- небо: настоящая панорама Млечного Пути
sky = load('8k_stars_milky_way.jpg', 8192)
save(sky, 'sky_8k.webp', 84)
save(fit(sky, 4096, 2048), 'sky_4k.webp', 84)


# --- туманности: убираем фон в чёрный (при сложении он не будет виден), край гасим маской в шейдере
def levels(im, black, gamma=1.0, top_fade=None):
    lut = [round(255 * max(0.0, (i / 255 - black) / (1 - black)) ** gamma) for i in range(256)]
    im = im.point(lut * 3)
    if top_fade:  # плавно убираем верхнюю часть кадра (голубое небо над «скалами» Киля)
        a, b = top_fade
        col = [round(255 * min(1.0, max(0.0, (y / (im.height - 1) - a) / (b - a))) ** 2) for y in range(im.height)]
        grad = Image.new('L', (1, im.height)); grad.putdata(col)
        im = ImageChops.multiply(im, grad.resize(im.size).convert('RGB'))
    return im


neb = [
    ('neb_carina', 'weic2205a.jpg', 2048, dict(black=0.05, gamma=1.15, top_fade=(0.12, 0.42))),
    ('neb_tarantula', 'weic2212a.jpg', 2048, dict(black=0.06, gamma=1.2)),
    ('neb_westerlund', 'heic1509a.jpg', 2048, dict(black=0.06, gamma=1.2)),
]
for out, src, side, kw in neb:
    im = load(src, side)
    im.thumbnail((side, side), Image.LANCZOS)
    im = levels(im.filter(ImageFilter.GaussianBlur(0.6)), **kw)
    save(im, f'{out}.webp', 84)
    save(fit(im, im.width // 2, im.height // 2), f'{out}_m.webp', 82)
