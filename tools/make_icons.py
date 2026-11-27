#!/usr/bin/env python3
"""CoroK のアイコンを作る（開発用。Pillow が要る。アプリの実行には使わない）。
朱印（旅の手帳に押す印）の地に、空欄を表す「コ」の括弧。使い方: python3 tools/make_icons.py
出力: icons/icon-180.png / icon-192.png / icon-512.png と、index.html の <head> に入れる小さいアイコンの base64（tools/_icons_b64.json）"""
import base64, io, json, os, random
from PIL import Image, ImageChops, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
S = 1024                      # 作業用の大きさ。最後に縮める
NAVY_TOP, NAVY_BOT = (17, 36, 62), (8, 16, 30)
SHU = (233, 87, 63)           # 朱
PAPER = (247, 236, 211)       # 和紙の白
SAND = (240, 217, 168)

def gradient():
    im = Image.new('RGB', (S, S), NAVY_BOT)
    px = im.load()
    for y in range(S):
        t = y / (S - 1)
        c = tuple(int(NAVY_TOP[i] * (1 - t) + NAVY_BOT[i] * t) for i in range(3))
        for x in range(S): px[x, y] = c
    return im

def build():
    im = gradient().convert('RGBA')
    d = ImageDraw.Draw(im)
    # 背景に、旅の路線を思わせる細い砂色の曲線と駅の点
    pts = [(-40, 860), (260, 800), (520, 880), (800, 790), (1080, 840)]
    d.line(pts, fill=SAND + (55,), width=6, joint='curve')
    for (x, y) in [(260, 800), (520, 880), (800, 790)]:
        d.ellipse((x - 11, y - 11, x + 11, y + 11), fill=SAND + (95,))
    # 朱印（角丸の四角）
    m = 214; box = (m, m - 30, S - m, S - m - 30)
    mix = lambda c1, c2, k: tuple(int(c1[i] * (1 - k) + c2[i] * k) for i in range(3))
    seal = Image.new('RGBA', (S, S), (0, 0, 0, 0)); sd = ImageDraw.Draw(seal)
    sd.rounded_rectangle(box, radius=70, fill=SHU + (255,))
    inset = 30
    sd.rounded_rectangle((box[0] + inset, box[1] + inset, box[2] - inset, box[3] - inset), radius=44, outline=mix(SHU, PAPER, .5) + (255,), width=7)
    # 「コ」: 上の横棒・右の縦棒・下の横棒（空欄を括る括弧のかたち）
    cx0, cx1 = 372, 652; cy0, cy1 = 330, 640; w = 62
    sd.rounded_rectangle((cx0, cy0, cx1, cy0 + w), radius=14, fill=PAPER + (255,))
    sd.rounded_rectangle((cx1 - w, cy0, cx1, cy1), radius=14, fill=PAPER + (255,))
    sd.rounded_rectangle((cx0, cy1 - w, cx1, cy1), radius=14, fill=PAPER + (255,))
    # かすれ: インクが薄くなった所を、周りの色に少し寄せた小さな点で表す（透けさせない）
    rnd = random.Random(7)
    layer = Image.new('RGBA', (S, S), (0, 0, 0, 0)); ld = ImageDraw.Draw(layer)
    for _ in range(520):
        x, y = rnd.randrange(box[0], box[2]), rnd.randrange(box[1], box[3]); r = rnd.choice((2, 2, 3, 3, 5))
        ld.ellipse((x - r, y - r, x + r, y + r), fill=mix(SHU, PAPER, rnd.choice((.22, .3, .38))) + (255,))
    layer = layer.filter(ImageFilter.GaussianBlur(.9))
    seal_a = seal.getchannel('A')
    seal = Image.composite(Image.alpha_composite(seal, layer), seal, seal_a)
    # 影を落として背景に載せる
    shadow = Image.new('RGBA', (S, S), (0, 0, 0, 0)); sh = ImageDraw.Draw(shadow)
    sh.rounded_rectangle((box[0], box[1] + 22, box[2], box[3] + 22), radius=70, fill=(0, 0, 0, 120))
    shadow = shadow.filter(ImageFilter.GaussianBlur(26))
    im = Image.alpha_composite(im, shadow); im = Image.alpha_composite(im, seal)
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
