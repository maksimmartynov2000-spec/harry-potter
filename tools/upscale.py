#!/usr/bin/env python3
"""Увеличивает исходники колоды в 2 раза нейросетью Real-ESRGAN (x2plus) — для крупного просмотра карт.

Исходники — папка img/ артефакта «Колода Ярославы» (815×1110). На выходе — PNG 1630×2220 с теми же именами;
дальше их берёт tools/cards.py --x2 <папка> (там же из оригинала возвращаются лица и мелкие надписи — см. KEEP).

Нужно (в git не кладётся, ставится в отдельное окружение):
  python3 -m venv .work/sr && .work/sr/bin/pip install spandrel pillow numpy   (torch подтянется сам)
  веса: https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.1/RealESRGAN_x2plus.pth → .work/sr/x2.pth
Запуск: .work/sr/bin/python -I tools/upscale.py <папка img> <папка для результата> [веса]
Около 35 с на карту на 4 ядрах; уже готовые файлы пропускаются.
"""
import glob
import os
import sys
import time

import numpy as np
import spandrel
import torch
from PIL import Image


def upscale(model, im, tile=320, pad=16):
    """Картинка целиком в 2 раза, кусками tile×tile с перекрытием pad (стыков не видно, памяти мало)."""
    a = torch.from_numpy(np.asarray(im, dtype=np.float32) / 255).permute(2, 0, 1)[None]
    _, _, H, W = a.shape
    out = torch.zeros(1, 3, H * 2, W * 2)
    with torch.inference_mode():
        for y in range(0, H, tile):
            for x in range(0, W, tile):
                y0, x0 = max(0, y - pad), max(0, x - pad)
                y1, x1 = min(H, y + tile + pad), min(W, x + tile + pad)
                r = model(a[:, :, y0:y1, x0:x1])
                h, w = min(tile, H - y), min(tile, W - x)
                out[:, :, y * 2:(y + h) * 2, x * 2:(x + w) * 2] = r[:, :, (y - y0) * 2:(y - y0 + h) * 2, (x - x0) * 2:(x - x0 + w) * 2]
    o = (out[0].clamp(0, 1).permute(1, 2, 0).numpy() * 255 + 0.5).astype(np.uint8)
    return Image.fromarray(o)


def main():
    if len(sys.argv) < 3:
        print(__doc__)
        return 2
    src, dst = sys.argv[1], sys.argv[2]
    weights = sys.argv[3] if len(sys.argv) > 3 else '.work/sr/x2.pth'
    torch.set_num_threads(os.cpu_count() or 4)
    model = spandrel.ModelLoader().load_from_file(weights).eval()
    if model.scale != 2:
        raise SystemExit('нужна модель ×2')
    os.makedirs(dst, exist_ok=True)
    for f in sorted(glob.glob(os.path.join(src, '*.jpg'))):
        out = os.path.join(dst, os.path.basename(f)[:-4] + '.png')
        if os.path.exists(out):
            continue
        t = time.time()
        upscale(model, Image.open(f).convert('RGB')).save(out)
        print(out, f'{time.time() - t:.0f} с', flush=True)
    return 0


if __name__ == '__main__':
    sys.exit(main())
