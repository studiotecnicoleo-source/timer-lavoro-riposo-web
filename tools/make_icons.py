# Icone: stesso disegno dell'app Android (cerchio verde lavoro / blu riposo con lancetta).
import sys
from PIL import Image, ImageDraw
out = sys.argv[1]
def draw(s, full_bg):
    S = s * 4
    im = Image.new("RGBA", (S, S), (18, 20, 23, 255) if full_bg else (0, 0, 0, 0))
    dr = ImageDraw.Draw(im)
    if not full_bg:
        m = S * 0.06; dr.ellipse([m, m, S - m, S - m], fill=(18, 20, 23, 255))
    m2 = S * (0.20 if full_bg else 0.13)
    dr.pieslice([m2, m2, S - m2, S - m2], -90, 150, fill=(46, 125, 50, 255))
    dr.pieslice([m2, m2, S - m2, S - m2], 150, 270, fill=(21, 101, 192, 255))
    c = S / 2; r = S * (0.09 if full_bg else 0.11)
    dr.ellipse([c - r, c - r, c + r, c + r], fill=(236, 239, 241, 255))
    dr.line([c, c, c, m2 + S * 0.07], fill=(236, 239, 241, 255), width=int(S * 0.045))
    return im.resize((s, s), Image.LANCZOS)
draw(180, True).convert("RGB").save(f"{out}/apple-touch-icon.png")   # iOS: quadrata, piena
draw(192, False).save(f"{out}/icon-192.png")
draw(512, False).save(f"{out}/icon-512.png")
draw(512, True).save(f"{out}/icon-maskable-512.png")
