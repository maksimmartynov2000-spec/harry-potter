#!/usr/bin/env python3
"""Готовит картинки карт для игры из файлов колоды (артефакт «Колода Ярославы», папка img/).

Исходники: 815×1110, вокруг карты — тёмное поле под обрез. Золотая рамка — x 80…734, y 80…1029; карта берётся с бортиком PAD.
На выходе:
  cards/l/<id>.jpg — карта целиком, 711×1006, с --x2 — 1422×2012 (крупный просмотр);
  cards/m/<id>.jpg — 400×566 (стол и рука).
id — масть и достоинство: g — Гриффиндор, s — Слизерин, r — Когтевран, h — Пуффендуй; 2…10, 11 — валет,
12 — дама, 13 — король, 14 — туз. Рубашка — back. Джокеры в игре не нужны.

Карты идут как есть, без правок (решение владельца). Крупные (l) — с 16.12.2026 в 2 раза больше:
исходник увеличен нейросетью (tools/upscale.py), а лица людей, питомцев и мелкие надписи (KEEP) взяты из оригинала,
просто увеличены, — нейросеть их не перерисовывает. Стол и рука (m) — из оригинала, как раньше.

Запуск: python3 tools/cards.py <папка с img из артефакта> [--x2 <папка с PNG от tools/upscale.py>]
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
BOX = (80, 80, 735, 1030)          # золотая рамка карты в исходнике (655×950)
PAD = 28                           # тёмный бортик вокруг рамки, как у настоящей карты (решение от 17.12.2026)
CUT = (BOX[0] - PAD, BOX[1] - PAD, BOX[2] + PAD, BOX[3] + PAD)   # карта с бортиком: 711×1006
CW, CH = CUT[2] - CUT[0], CUT[3] - CUT[1]
ORDER = [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2]  # порядок файлов _00…_12
M_W = 400
X2 = 2                             # во сколько раз крупная карта больше исходника (с --x2)
# Места, которые остаются из оригинала (координаты исходника 815×1110): лица и питомцы — настоящие,
# мелкие надписи — без «дорисованных» букв. Переход к увеличенному — плавный, FEATHER пикселей исходника.
KEEP = {
    'h_09': [(365, 575, 520, 775)],    # портрет в рамке на «Шоколадной лягушке»
    'r_04': [(250, 480, 465, 700)],    # собака и кошка в зеркале
    'r_09': [(272, 530, 552, 620)],    # надпись на письме
    'r_12': [(378, 832, 552, 898)],    # надпись на коробке
}
FEATHER = 6




def back_card(src, s=1):
    """Рубашка: s — масштаб (src уже увеличен в s раз), на выходе CW·s × CH·s — как лицо карты с бортиком."""
    im = Image.open(src).convert('RGB')
    W, H = CW * s, CH * s
    z = 668 / 655            # узор рубашки (668×969 исходника) ложится в рамку 655×950, вокруг — тёмный бортик
    w, h = CW * z * s, CH * z * s
    cx, cy = (77 + 738) / 2 * s, (89 + 1020) / 2 * s
    im = im.crop((round(cx - w / 2), round(cy - h / 2), round(cx + w / 2), round(cy + h / 2))).resize((W, H), Image.LANCZOS)
    # за рамкой — ровное тёмное поле (край узора туда не выходит), цвет — из угла самой рубашки
    dark = im.crop((0, 0, PAD * s // 2, PAD * s // 2)).resize((1, 1), Image.BOX).getpixel((0, 0))
    mk = Image.new('L', (W * 4, H * 4), 255)
    ImageDraw.Draw(mk).rounded_rectangle(((PAD + 4) * s * 4, (PAD + 4) * s * 4, (CW - PAD - 4) * s * 4, (CH - PAD - 4) * s * 4), radius=20 * s * 4, fill=0)
    im = Image.composite(Image.new('RGB', (W, H), dark), im, mk.resize((W, H), Image.LANCZOS))
    # золотая рамка на месте рамки лиц (рисуем крупно — края гладкие); размеры — в пикселях карты CW×CH
    k = 4 * s
    ov = Image.new('RGBA', (CW * k, CH * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    a, b = PAD + 3, PAD + 12
    d.rounded_rectangle((a * k, a * k, (CW - a) * k, (CH - a) * k), radius=21 * k, outline=(214, 179, 95, 255), width=5 * k)
    d.rounded_rectangle((b * k, b * k, (CW - b) * k, (CH - b) * k), radius=14 * k, outline=(214, 179, 95, 120), width=1 * k)
    ov = ov.resize((W, H), Image.LANCZOS)
    im.paste(ov, (0, 0), ov)
    return im


def face_x2(src, up, name):
    """Крупная карта из увеличенного исходника; места из KEEP — из оригинала (просто увеличенного)."""
    big = Image.open(up).convert('RGB')
    orig = Image.open(src).convert('RGB')
    if big.size != (orig.width * X2, orig.height * X2):
        raise SystemExit(f'{up}: размер {big.size}, нужен {(orig.width * X2, orig.height * X2)}')
    boxes = KEEP.get(name, [])
    if boxes:
        plain = orig.resize(big.size, Image.LANCZOS)
        mask = Image.new('L', big.size, 0)
        d = ImageDraw.Draw(mask)
        for x0, y0, x1, y1 in boxes:
            d.rounded_rectangle((x0 * X2, y0 * X2, x1 * X2, y1 * X2), radius=FEATHER * X2 * 2, fill=255)
        mask = mask.filter(ImageFilter.GaussianBlur(FEATHER * X2))
        big = Image.composite(plain, big, mask)
    return big.crop(tuple(v * X2 for v in CUT))


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    src = Path(sys.argv[1])
    x2 = Path(sys.argv[sys.argv.index('--x2') + 1]) if '--x2' in sys.argv else None
    for sub in ('l', 'm'):
        (ROOT / 'cards' / sub).mkdir(parents=True, exist_ok=True)
    jobs = [('back', None)]
    for s in 'gsrh':
        for i, rank in enumerate(ORDER):
            jobs.append((f'{s}{rank}', f'{s}_{i:02d}'))
    total = 0
    for cid, name in jobs:
        if name is None:
            im = back_card(src / 'back.jpg')
            big = back_card(x2 / 'back.png', X2) if x2 else im
        else:
            im = Image.open(src / f'{name}.jpg').convert('RGB')
            im = im.crop(CUT)
            big = face_x2(src / f'{name}.jpg', x2 / f'{name}.png', name) if x2 else im
        l = ROOT / 'cards' / 'l' / f'{cid}.jpg'
        m = ROOT / 'cards' / 'm' / f'{cid}.jpg'
        big.save(l, quality=86 if x2 else 88, optimize=True, progressive=True)
        im.resize((M_W, round(M_W * im.height / im.width)), Image.LANCZOS).save(m, quality=86, optimize=True, progressive=True)
        total += l.stat().st_size + m.stat().st_size
    print(f'карт: {len(jobs)}, всего {total / 1024 / 1024:.1f} МБ')
    return 0


if __name__ == '__main__':
    sys.exit(main())
