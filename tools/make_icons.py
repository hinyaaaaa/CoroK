#!/usr/bin/env python3
"""CoroK のアイコンを作る（開発用。Pillow が要る。アプリの実行には使わない）。
紺の地に、白い太い括弧「[ ● ]」と、その中の朱の太陽（空欄が埋まる＝覚える）。白黒にしても形と明暗で分かる。使い方: python3 tools/make_icons.py
出力: icons/icon-180.png / icon-192.png / icon-512.png と、index.html の <head> に入れる小さいアイコンの base64（tools/_icons_b64.json）"""
import base64, io, json, math, os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 2048                      # 作業用の大きさ（なめらかに縮めるため大きく描く）
PAPER = (255, 255, 255)       # 白（括弧）
SHU = (236, 92, 62)           # 朱（太陽）。白黒にしても、白と背景の中間の灰色になる
NAVY_TOP, NAVY_BOT = (16, 30, 60), (6, 12, 28)   # 背景（ほぼ平らな紺。白黒でも括弧とはっきり分かれる）

def lerp(a, b, t): return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(len(a)))

def build():
    # 背景: ほぼ平らな紺（上がわずかに明るい）
    col = Image.new('RGB', (1, S))
    for y in range(S): col.putpixel((0, y), lerp(NAVY_TOP, NAVY_BOT, y / (S - 1)))
    im = col.resize((S, S)).convert('RGBA')
    # 図柄: 太い括弧「[ ● ]」。空欄を括る括弧の中に、朱の太陽が収まる（空欄が埋まる＝覚える）。小さくしても形で分かる
    cx = cy = S // 2
    half = int(S * 0.27)             # 括弧の半分の高さ・幅（マスク時の安全領域に収める）
    w = int(S * 0.098)                # 線の太さ
    arm = int(S * 0.20)              # 括弧の腕の長さ
    r = int(w * 0.38)
    d = ImageDraw.Draw(im)
    x0, x1, y0, y1 = cx - half, cx + half, cy - half, cy + half
    for sign, xe in ((1, x0), (-1, x1)):
        xa = xe if sign == 1 else xe - w
        d.rounded_rectangle((xa, y0, xa + w, y1), radius=r, fill=PAPER)                       # 縦
        ax0, ax1 = (xe, xe + arm) if sign == 1 else (xe - arm, xe)
        d.rounded_rectangle((ax0, y0, ax1, y0 + w), radius=r, fill=PAPER)                     # 上の腕
        d.rounded_rectangle((ax0, y1 - w, ax1, y1), radius=r, fill=PAPER)                     # 下の腕
    sun_r = int(S * 0.112)
    d.ellipse((cx - sun_r, cy - sun_r, cx + sun_r, cy + sun_r), fill=SHU)
    return im.convert('RGB')

def save(im, size, path):
    im.resize((size, size), Image.LANCZOS).save(path, optimize=True)

def b64(im, size):
    buf = io.BytesIO(); im.resize((size, size), Image.LANCZOS).save(buf, 'PNG', optimize=True)
    return base64.b64encode(buf.getvalue()).decode('ascii')

if __name__ == '__main__':
    im = build()
    os.makedirs(os.path.join(ROOT, 'icons'), exist_ok=True)
    for n in (180, 192, 512): save(im, n, os.path.join(ROOT, 'icons', f'icon-{n}.png'))
    out = {str(n): b64(im, n) for n in (180, 167, 152, 120, 32, 16)}
    json.dump(out, open(os.path.join(ROOT, 'tools', '_icons_b64.json'), 'w'))
    print('icons ok', {k: len(v) for k, v in out.items()})
