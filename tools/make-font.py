#!/usr/bin/env python3
"""Заготовляє згладжені літери Inter (SIL OFL) для карток бота: worker/src/font-data.mjs.
Запуск: python3 tools/make-font.py  (потрібні Pillow і шрифти Inter)."""
import base64, json, sys
from PIL import Image, ImageDraw, ImageFont
D = "/usr/share/fonts/opentype/inter/"
# ключ = «масштаб» у малювальнику: файл, розмір у пікселях
SIZES = {1: ("Inter-Medium.otf", 11), 2: ("Inter-Medium.otf", 18), 3: ("Inter-SemiBold.otf", 28), 4: ("Inter-Bold.otf", 38)}
CHARS = "0123456789 :.-,/%+" + "абвгґдеєжзиіїйклмнопрстуфхцчшщьюя" + "АБВГҐДЕЄЖЗИІЇЙКЛМНОПРСТУФХЦЧШЩЬЮЯ"
out = {}
for scale, (fn, px) in SIZES.items():
    f = ImageFont.truetype(D + fn, px)
    cap = -f.getbbox("H", anchor="ls")[1]
    dig = max(f.getlength(c) for c in "0123456789")
    tab = scale <= 2  # рівні цифри лише в дрібних підписах; великі (черга, час) з природними проміжками
    glyphs = {}
    for ch in CHARS:
        adv = dig if (tab and ch in "0123456789") else (f.getlength(ch) if ch != " " else px * 0.3)
        if ch == " ":
            glyphs[ch] = [round(adv, 2), 0, 0, 0, 0, ""]
            continue
        x0, y0, x1, y1 = f.getbbox(ch, anchor="ls")
        w, h = x1 - x0, y1 - y0
        im = Image.new("L", (w, h), 0)
        ImageDraw.Draw(im).text((-x0, -y0), ch, font=f, fill=255, anchor="ls")
        glyphs[ch] = [round(adv, 2), x0, y0 + cap, w, h, base64.b64encode(im.tobytes()).decode()]
    out[scale] = {"cap": cap, "g": glyphs}
js = "// Створено tools/make-font.py з Inter (SIL Open Font License). Не редагувати руками.\nexport var FONTS = " + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n"
open("worker/src/font-data.mjs", "w", encoding="utf-8").write(js)
print(len(js) // 1024, "KB")
