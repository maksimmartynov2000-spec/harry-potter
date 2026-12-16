#!/usr/bin/env python3
"""Собирает index.html из исходников в src/.

src/page.html — каркас страницы с метками:
  /*@CSS@*/  — src/style.css
  /*@JS@*/   — src/js/*.js по алфавиту, всё в одной общей области

Библиотеки QR-кодов (src/vendor/) не встраиваются: они нужны только для игры по Wi‑Fi,
поэтому копируются рядом с index.html (vendor-qr.js, vendor-jsqr.js) и загружаются, когда понадобятся.
Картинки колоды в сборку не входят: они лежат зашифрованными в deck/ (tools/encrypt.js).

Метка сборки берётся из прежнего index.html: если содержимое не изменилось,
tools/stamp.py оставит её прежней и приложения у пользователей зря не перезагрузятся.

Запуск: python3 tools/build.py   (потом python3 tools/stamp.py)
        python3 tools/build.py --out=.work/x.html   — собрать в другой файл
"""
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'src'
META = re.compile(r'(<meta name="app-build" content=")([^"]*)(">)')
LIMIT_KB = 600


def read(p: Path) -> str:
    return p.read_text(encoding='utf-8').rstrip() + '\n'


def main() -> int:
    page = read(SRC / 'page.html')
    css = read(SRC / 'style.css')
    parts = ['/* ===== ' + p.relative_to(SRC).as_posix() + ' ===== */\n' + read(p) for p in sorted((SRC / 'js').glob('*.js'))]
    js = '\n'.join(parts)
    if '</script' in js.lower():
        print('В скрипте есть «</script» — так страницу собирать нельзя')
        return 2
    for mark in ('/*@CSS@*/', '/*@JS@*/'):
        if page.count(mark) != 1:
            print(f'В src/page.html должна быть ровно одна метка {mark}')
            return 2
    out = page.replace('/*@CSS@*/', css.rstrip()).replace('/*@JS@*/', js.rstrip())

    target = ROOT / 'index.html'
    out_arg = [a.split('=', 1)[1] for a in sys.argv[1:] if a.startswith('--out=')]
    if out_arg:
        target = ROOT / out_arg[0]
        target.parent.mkdir(parents=True, exist_ok=True)
    elif target.exists():  # сохраняем прежнюю метку — stamp.py обновит её, только если что-то поменялось
        old = META.search(target.read_text(encoding='utf-8'))
        if old:
            out = META.sub(lambda m: m.group(1) + old.group(2) + m.group(3), out, count=1)
    target.write_text(out, encoding='utf-8')
    if not out_arg:
        for src, dst in (('qrcode.js', 'vendor-qr.js'), ('jsqr.js', 'vendor-jsqr.js')):
            data = (SRC / 'vendor' / src).read_bytes()
            if not (ROOT / dst).exists() or (ROOT / dst).read_bytes() != data:
                (ROOT / dst).write_bytes(data)
    kb = len(out.encode('utf-8')) / 1024
    print(f'{target.relative_to(ROOT)}: {kb:.0f} КБ')
    if kb > LIMIT_KB:
        print(f'Больше {LIMIT_KB} КБ — проверьте, что попало в сборку')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
