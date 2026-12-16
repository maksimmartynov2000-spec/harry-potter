#!/usr/bin/env python3
"""Готовит картинки карт для игры из файлов колоды (артефакт «Колода Ярославы», папка img/).

Исходники: 815×1110, вокруг карты — тёмное поле под обрез. Карта (по золотой рамке) — x 80…734, y 80…1029.
На выходе:
  cards/l/<id>.jpg — карта целиком, 655×950 (крупный просмотр);
  cards/m/<id>.jpg — 400×580 (стол и рука).
id — масть и достоинство: g — Гриффиндор, s — Слизерин, r — Когтевран, h — Пуффендуй; 2…10, 11 — валет,
12 — дама, 13 — король, 14 — туз. Рубашка — back. Джокеры в игре не нужны.

Карты идут как есть, без правок (решение владельца).

Запуск: python3 tools/cards.py <папка с img из артефакта>
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
BOX = (80, 80, 735, 1030)          # рамка карты в исходнике
ORDER = [14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2]  # порядок файлов _00…_12
M_W = 400




def back_card(src):
    im = Image.open(src).convert('RGB')
    w, h = 668, 969  # пропорции лица карты, с запасом вокруг узора
    cx, cy = (77 + 738) / 2, (89 + 1020) / 2
    im = im.crop((round(cx - w / 2), round(cy - h / 2), round(cx + w / 2), round(cy + h / 2))).resize((655, 950), Image.LANCZOS)
    # золотая рамка по краю, как у лиц карт (рисуем крупно — края гладкие)
    k = 4
    ov = Image.new('RGBA', (655 * k, 950 * k), (0, 0, 0, 0))
    d = ImageDraw.Draw(ov)
    d.rounded_rectangle((3 * k, 3 * k, (655 - 3) * k, (950 - 3) * k), radius=21 * k, outline=(214, 179, 95, 255), width=5 * k)
    d.rounded_rectangle((12 * k, 12 * k, (655 - 12) * k, (950 - 12) * k), radius=14 * k, outline=(214, 179, 95, 120), width=1 * k)
    ov = ov.resize((655, 950), Image.LANCZOS)
    im.paste(ov, (0, 0), ov)
    return im


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    src = Path(sys.argv[1])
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
        else:
            im = Image.open(src / f'{name}.jpg').convert('RGB')
            im = im.crop(BOX)
        l = ROOT / 'cards' / 'l' / f'{cid}.jpg'
        m = ROOT / 'cards' / 'm' / f'{cid}.jpg'
        im.save(l, quality=88, optimize=True, progressive=True)
        im.resize((M_W, round(M_W * im.height / im.width)), Image.LANCZOS).save(m, quality=86, optimize=True, progressive=True)
        total += l.stat().st_size + m.stat().st_size
    print(f'карт: {len(jobs)}, всего {total / 1024 / 1024:.1f} МБ')
    return 0


if __name__ == '__main__':
    sys.exit(main())
