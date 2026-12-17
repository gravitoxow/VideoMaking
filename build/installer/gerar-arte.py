"""Gera as imagens do instalador do VideoMaking (build/installer/art/<escala>/*.bmp e sidebar.bmp).

As imagens já vão prontas no repositório. Rode de novo só para mudar a arte:
    python build/installer/gerar-arte.py caminho/do/icone.png [pasta/das/fontes/Inter]
Precisa de Pillow e das fontes Inter em .otf (https://rsms.me/inter). Gera uma versão por escala de tela
(100%, 125%, 150%, 175% e 200%), para o texto ficar nítido em qualquer configuração do Windows.

Layout em pixels na escala 100% (o instalador usa as mesmas medidas em build/installer/installer.nsh):
  janela 600x380 · painel 40,246 520x100 · botão 190,252 220x48 · fechar 556,12 32x32 · barra 150,290 300x4
"""
import os
import sys

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ICON = sys.argv[1] if len(sys.argv) > 1 else os.path.join(HERE, '..', 'icon.png')
FONTS = sys.argv[2] if len(sys.argv) > 2 else '/usr/share/fonts/opentype/inter'
SCALES = [100, 125, 150, 175, 200]

W, H = 600, 380
PANEL = (40, 246, 520, 100)
BUTTON = (190, 252, 220, 48)
CLOSE = (556, 12, 32, 32)
BAR = (150, 290, 300, 4)

BG = (11, 11, 18)
TEXT = (238, 240, 246)
MUTED = (163, 171, 192)
DIM = (124, 132, 155)
VIOLET = (139, 92, 246)
PINK = (236, 72, 153)
TRACK = (52, 42, 78)

PANELS = {
    'inst': ('Instalando o VideoMaking…', 'Leva menos de um minuto. Depois o app abre sozinho.'),
    'upd': ('Atualizando o VideoMaking…', 'Seus vídeos, chave e projetos continuam como estão.'),
    'done': ('Pronto! Abrindo o VideoMaking…', 'Bons vídeos!'),
}
WELCOME_LINES = (
    'Instala só para o seu usuário, sem pedir permissão de administrador.',
    'Cria atalhos na Área de Trabalho e no Menu Iniciar.',
)

icon_src = Image.open(ICON).convert('RGBA')


def font(name, px):
    return ImageFont.truetype(os.path.join(FONTS, name), px)


def glow(size, center, radius, color, alpha):
    """Brilho radial suave (feito em 1/4 do tamanho e ampliado)."""
    w, h = size
    q = Image.new('L', (max(1, w // 4), max(1, h // 4)), 0)
    d = ImageDraw.Draw(q)
    cx, cy, r = center[0] / 4, center[1] / 4, radius / 4
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=int(255 * alpha))
    q = q.filter(ImageFilter.GaussianBlur(r * 0.55))
    mask = q.resize((w, h), Image.BICUBIC)
    layer = Image.new('RGB', (w, h), color)
    return layer, mask


def background(s, w=W, h=H, icon_at=None, curves=True):
    k = s / 100
    img = Image.new('RGB', (round(w * k), round(h * k)), BG)
    size = img.size
    for center, radius, color, alpha in (
        ((60 * k, -60 * k), 420 * k, (109, 40, 217), 0.48),
        ((w * k + 30 * k, h * k + 50 * k), 400 * k, (219, 39, 119), 0.36),
    ):
        layer, mask = glow(size, center, radius, color, alpha)
        img.paste(layer, (0, 0), mask)
    if icon_at:
        layer, mask = glow(size, icon_at, 150 * k, (168, 85, 247), 0.30)
        img.paste(layer, (0, 0), mask)
    if curves:
        # linhas de "nós" bem discretas, como no ícone
        over = Image.new('L', size, 0)
        d = ImageDraw.Draw(over)
        lw = max(1, round(1.2 * k))
        for (x0, y0, x1, y1) in ((-20, 300, 170, 400), (-20, 340, 140, 430), (470, -20, 640, 90), (430, -30, 640, 50)):
            pts = []
            for i in range(41):
                t = i / 40
                e = t * t * (3 - 2 * t)
                pts.append(((x0 + (x1 - x0) * t) * k, (y0 + (y1 - y0) * e) * k))
            d.line(pts, fill=34, width=lw)
        img.paste(Image.new('RGB', size, (200, 170, 255)), (0, 0), over)
    return img


def border(img, s):
    k = s / 100
    d = ImageDraw.Draw(img, 'RGBA')
    d.rectangle((0, 0, img.width - 1, img.height - 1), outline=(255, 255, 255, 22), width=max(1, round(k)))


def paste_icon(img, s, box_px, xy):
    k = s / 100
    n = round(box_px * k)
    ic = icon_src.resize((n, n), Image.LANCZOS)
    x, y = round(xy[0] * k), round(xy[1] * k)
    # sombra
    sh = Image.new('L', img.size, 0)
    sh.paste(ic.getchannel('A').point(lambda a: a * 0.55), (x, y + round(6 * k)))
    sh = sh.filter(ImageFilter.GaussianBlur(10 * k))
    img.paste(Image.new('RGB', img.size, (0, 0, 0)), (0, 0), sh)
    img.paste(ic, (x, y), ic)


def text_center(img, s, y, txt, fnt, color):
    d = ImageDraw.Draw(img)
    k = s / 100
    l, t, r, b = d.textbbox((0, 0), txt, font=fnt)
    d.text(((img.width - (r - l)) / 2 - l, y * k), txt, font=fnt, fill=color)


def gradient_text(img, s, y, a, b_txt, fnt):
    """'Video' em branco + 'Making' no degradê roxo → rosa, centralizado."""
    k = s / 100
    d = ImageDraw.Draw(img)
    wa = d.textlength(a, font=fnt)
    wb = d.textlength(b_txt, font=fnt)
    x0 = (img.width - (wa + wb)) / 2
    d.text((x0, y * k), a, font=fnt, fill=TEXT)
    mask = Image.new('L', img.size, 0)
    ImageDraw.Draw(mask).text((x0 + wa, y * k), b_txt, font=fnt, fill=255)
    grad = Image.new('RGB', img.size)
    gx0, gx1 = int(x0 + wa), int(x0 + wa + wb)
    gd = ImageDraw.Draw(grad)
    for x in range(gx0, gx1 + 1):
        t = (x - gx0) / max(1, gx1 - gx0)
        c = tuple(round(VIOLET[i] + (PINK[i] - VIOLET[i]) * t) for i in range(3))
        gd.line(((x, 0), (x, img.height)), fill=c)
    img.paste(grad, (0, 0), mask)


def base(s):
    img = background(s, icon_at=(300 * s / 100, 92 * s / 100))
    paste_icon(img, s, 96, (252, 40))
    gradient_text(img, s, 148, 'Video', 'Making', font('InterDisplay-Bold.otf', round(34 * s / 100)))
    text_center(img, s, 199, 'Estúdio de vídeo com IA', font('Inter-Regular.otf', round(15 * s / 100)), MUTED)
    border(img, s)
    return img


def crop(img, s, rect):
    k = s / 100
    x, y, w, h = rect
    return img.crop((round(x * k), round(y * k), round(x * k) + round(w * k), round(y * k) + round(h * k)))


def rounded_rect(d, box, r, **kw):
    d.rounded_rectangle(box, radius=r, **kw)


def welcome(s, bg):
    k = s / 100
    img = bg.copy()
    x, y, w, h = [v * k for v in BUTTON]
    # brilho do botão
    halo = Image.new('L', img.size, 0)
    rounded_rect(ImageDraw.Draw(halo), (x + 6 * k, y + 10 * k, x + w - 6 * k, y + h + 4 * k), h / 2, fill=120)
    halo = halo.filter(ImageFilter.GaussianBlur(14 * k))
    img.paste(Image.new('RGB', img.size, (190, 70, 200)), (0, 0), halo)
    # botão em degradê
    btn = Image.new('RGB', (round(w), round(h)))
    bd = ImageDraw.Draw(btn)
    for i in range(btn.width):
        t = i / max(1, btn.width - 1)
        bd.line(((i, 0), (i, btn.height)), fill=tuple(round(VIOLET[c] + (PINK[c] - VIOLET[c]) * t) for c in range(3)))
    shine = Image.new('L', btn.size, 0)
    sd = ImageDraw.Draw(shine)
    for j in range(btn.height // 2):
        sd.line(((0, j), (btn.width, j)), fill=round(38 * (1 - j / (btn.height / 2))))
    btn.paste(Image.new('RGB', btn.size, (255, 255, 255)), (0, 0), shine)
    m = Image.new('L', (btn.width * 4, btn.height * 4), 0)
    rounded_rect(ImageDraw.Draw(m), (0, 0, m.width - 1, m.height - 1), m.height / 2, fill=255)
    m = m.resize(btn.size, Image.LANCZOS)
    img.paste(btn, (round(x), round(y)), m)
    d = ImageDraw.Draw(img)
    f = font('Inter-SemiBold.otf', round(16 * k))
    l, t, r, b = d.textbbox((0, 0), 'Instalar', font=f)
    d.text((x + (w - (r - l)) / 2 - l, y + (h - (b - t)) / 2 - t), 'Instalar', font=f, fill=(255, 255, 255))
    fs = font('Inter-Regular.otf', round(12 * k))
    for i, line in enumerate(WELCOME_LINES):
        text_center(img, s, 314 + i * 18, line, fs, DIM)
    # fechar (x)
    cx, cy, cw, ch = [v * k for v in CLOSE]
    d2 = ImageDraw.Draw(img, 'RGBA')
    d2.ellipse((cx + 3 * k, cy + 3 * k, cx + cw - 3 * k, cy + ch - 3 * k), fill=(255, 255, 255, 14))
    a = 5.5 * k
    mx, my = cx + cw / 2, cy + ch / 2
    lw = max(1, round(1.6 * k))
    d2.line(((mx - a, my - a), (mx + a, my + a)), fill=MUTED + (255,), width=lw)
    d2.line(((mx - a, my + a), (mx + a, my - a)), fill=MUTED + (255,), width=lw)
    return img


def progress(s, bg, key):
    k = s / 100
    img = bg.copy()
    status, sub = PANELS[key]
    text_center(img, s, 256, status, font('Inter-Medium.otf', round(15 * k)), TEXT)
    x, y, w, h = [v * k for v in BAR]
    ImageDraw.Draw(img).rectangle((x, y, x + w - 1, y + h - 1), fill=TRACK)
    text_center(img, s, 306, sub, font('Inter-Regular.otf', round(12 * k)), DIM)
    return img


def save(img, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    img.convert('RGB').save(path, format='BMP')


for s in SCALES:
    out = os.path.join(HERE, 'art', str(s))
    bg = base(s)
    save(bg, os.path.join(out, 'bg.bmp'))
    w = welcome(s, bg)
    save(crop(w, s, PANEL), os.path.join(out, 'panel-welcome.bmp'))
    save(crop(w, s, BUTTON), os.path.join(out, 'button.bmp'))
    save(crop(w, s, CLOSE), os.path.join(out, 'close.bmp'))
    for key in PANELS:
        save(crop(progress(s, bg, key), s, PANEL), os.path.join(out, f'panel-{key}.bmp'))
    if s == 100:  # prévias para a documentação
        docs = os.path.join(HERE, '..', '..', 'docs', 'instalador')
        os.makedirs(docs, exist_ok=True)
        w.save(os.path.join(docs, 'boas-vindas.png'))
        progress(s, bg, 'inst').save(os.path.join(docs, 'instalando.png'))

# barra lateral da desinstalação (padrão do Windows), em 2x para telas de alta resolução
side = background(200, 164, 314, icon_at=(164, 230), curves=False)
paste_icon(side, 200, 84, (40, 72))
border(side, 200)
save(side, os.path.join(HERE, 'sidebar.bmp'))
print('ok')
