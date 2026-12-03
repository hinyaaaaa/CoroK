#!/usr/bin/env python3
"""CoroK のアイコンを作る（開発用。Pillow が要る。アプリの実行には使わない）。
夕暮れの空と重なる山並みの上に、空欄を括る「コ」の括弧。括弧の中に朱の太陽（空欄が埋まる＝覚える）。使い方: python3 tools/make_icons.py
出力: icons/icon-180.png / icon-192.png / icon-512.png と、index.html の <head> に入れる小さいアイコンの base64（tools/_icons_b64.json）"""
import base64, io, json, math, os
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 2048                      # 作業用の大きさ（なめらかに縮めるため大きく描く）
PAPER = (250, 241, 220)       # 和紙の白
SHU = (236, 92, 62)           # 朱

def lerp(a, b, t): return tuple(a[i] + (b[i] - a[i]) * t for i in range(len(a)))

def sky():
    stops = [(0.0, (9, 18, 40)), (0.45, (24, 42, 88)), (0.72, (92, 70, 124)), (0.88, (222, 120, 98)), (1.0, (248, 178, 112))]
    col = Image.new('RGB', (1, S))
    for y in range(S):
        t = y / (S - 1)
        for (t0, c0), (t1, c1) in zip(stops, stops[1:]):
            if t0 <= t <= t1: col.putpixel((0, y), tuple(int(v) for v in lerp(c0, c1, (t - t0) / (t1 - t0)))); break
    return col.resize((S, S)).convert('RGBA')

def glow(center, radius, color, alpha):
    g = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(g)
    d.ellipse((center[0] - radius, center[1] - radius, center[0] + radius, center[1] + radius), fill=color + (alpha,))
    return g.filter(ImageFilter.GaussianBlur(radius * 0.45))

def ridge(base, amp, seed, color, alpha=255):
    pts = [(-10, S + 10)]
    for x in range(-10, S + 11, 16):
        y = base - amp * (0.55 * math.sin(x / 330 + seed) + 0.3 * math.sin(x / 140 + seed * 2.1) + 0.15 * math.sin(x / 61 + seed * 3.3))
        pts.append((x, y))
    pts.append((S + 10, S + 10))
    m = Image.new('RGBA', (S, S), (0, 0, 0, 0)); ImageDraw.Draw(m).polygon(pts, fill=color + (alpha,))
    return m

def build():
    im = sky()
    sun_c = (int(S * 0.5), int(S * 0.5)); sun_r = int(S * 0.115)
    im = Image.alpha_composite(im, glow(sun_c, int(S * 0.34), (255, 170, 110), 110))
    im = Image.alpha_composite(im, ridge(int(S * 0.80), 120, 1.0, (70, 62, 112), 255))
    im = Image.alpha_composite(im, ridge(int(S * 0.87), 100, 3.0, (40, 40, 86), 255))
    im = Image.alpha_composite(im, ridge(int(S * 0.94), 70, 5.0, (14, 22, 52), 255))
    # 括弧「コ」: 開いた側を左に。中に太陽が収まる。やわらかい影つき
    x0, x1, y0, y1, w, r = int(S * 0.27), int(S * 0.73), int(S * 0.23), int(S * 0.77), int(S * 0.082), int(S * 0.04)
    br = Image.new('RGBA', (S, S), (0, 0, 0, 0)); bd = ImageDraw.Draw(br)
    for box in ((x0, y0, x1, y0 + w), (x1 - w, y0, x1, y1), (x0, y1 - w, x1, y1)):
        bd.rounded_rectangle(box, radius=r, fill=PAPER + (255,))
    sh = Image.new('RGBA', (S, S), (0, 0, 0, 0)); sd = ImageDraw.Draw(sh)
    for box in ((x0, y0 + 22, x1, y0 + w + 22), (x1 - w, y0 + 22, x1, y1 + 22), (x0, y1 - w + 22, x1, y1 + 22)):
        sd.rounded_rectangle(box, radius=r, fill=(6, 10, 26, 150))
    im = Image.alpha_composite(im, sh.filter(ImageFilter.GaussianBlur(30)))
    # 太陽（朱の円。上が明るい）
    cx = int((x0 + x1 - w) / 2); cy = sun_c[1]
    disc = Image.new('RGBA', (S, S), (0, 0, 0, 0)); dd = ImageDraw.Draw(disc)
    dd.ellipse((cx - sun_r, cy - sun_r, cx + sun_r, cy + sun_r), fill=SHU + (255,))
    shade = Image.new('RGBA', (S, S), (0, 0, 0, 0)); sd2 = ImageDraw.Draw(shade)
    sd2.ellipse((cx - sun_r, cy - sun_r - sun_r * 0.35, cx + sun_r, cy + sun_r - sun_r * 0.35), fill=(255, 150, 96, 120))
    shade = shade.filter(ImageFilter.GaussianBlur(sun_r * 0.25))
    mask = disc.split()[3]
    shade.putalpha(Image.composite(shade.split()[3], Image.new('L', (S, S), 0), mask))
    im = Image.alpha_composite(im, glow((cx, cy), int(sun_r * 1.5), (255, 120, 80), 120))
    im = Image.alpha_composite(im, disc); im = Image.alpha_composite(im, shade)
    im = Image.alpha_composite(im, br)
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
