#!/usr/bin/env python3
"""Make the Cube pictures of KAC from docs/brand/cube-card.webp, the picture in Cube's card on the HackNyang home page.

usage: python3 scripts/brand_crop.py        needs Pillow (system python3-pil is enough; KAC itself does not use Python)
  apps/web/public/img/cube-{96,240}.png    the card: Cube at the desk in a violet ring, for the menu and the screens
  apps/web/public/img/cube-tab-{32,64}.png the same picture, closer to the face, for the browser tab
  apps/web/public/img/cube-touch.png       the picture without the ring, for the home screen of a phone (it rounds the corners itself)
  docs/images/kac.svg                      the picture inside the banner of the README
The ring has the measures of the home page (css/site.css, .ring). Modelled on scripts/brand_crop.py of LAC v1.3.1. Where the picture comes from: docs/brand/PROVENANCE.md.
"""
import base64
import io
import re
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
RING, INK = "#8d5cf6", "#3b2519"        # --c of .c-cube and --ink of the home page
FACE = (43, 0, 257, 214)                # the whole head with both ears and the headphones, centred, inside a circle
BIG = 1408                              # work size: every picture below is a downscale of it


def disc(margin):
    m = Image.new("L", (BIG, BIG), 0)
    ImageDraw.Draw(m).ellipse((margin, margin, BIG - 1 - margin, BIG - 1 - margin), fill=255)
    return m


def card(picture, ink=2.5 / 124, ring=.045):
    """The picture in a ring; ink and ring are widths as a share of the whole."""
    ink, edge = BIG * ink, BIG * (ink + ring)
    side = round(BIG - 2 * edge)
    c = Image.new("RGBA", (BIG, BIG), RING)
    c.paste(picture.resize((side, side), Image.LANCZOS), (round(edge), round(edge)), disc(edge).crop((round(edge), round(edge), round(edge) + side, round(edge) + side)))
    out = Image.new("RGBA", (BIG, BIG), INK)
    out.paste(c, (0, 0), disc(ink))
    out.putalpha(disc(0))
    return out


def banner(whole) -> None:
    """GitHub shows an SVG without loading other files, so the picture is written into it (twice the 142 px it is shown at)."""
    data = io.BytesIO()
    whole.resize((284, 284), Image.LANCZOS).save(data, "WEBP", quality=92, method=6)
    path = ROOT / "docs/images/kac.svg"
    text, n = re.subn(r'(<image id="cube"[^>]*? href=")[^"]*(")', lambda m: m[1] + "data:image/webp;base64," + base64.b64encode(data.getvalue()).decode() + m[2], path.read_text("utf-8"))
    if n != 1:
        raise SystemExit("docs/images/kac.svg has no place for the picture (<image id=\"cube\" … href=\"\">)")
    path.write_text(text, "utf-8")
    print(path.relative_to(ROOT), 284)


def main() -> None:
    picture = Image.open(ROOT / "docs/brand/cube-card.webp").convert("RGB")
    if not (0 <= FACE[0] < FACE[2] <= picture.width and 0 <= FACE[1] < FACE[3] <= picture.height):
        raise SystemExit("FACE leaves the picture: Pillow would fill the rest with black")
    whole, tab = card(picture), card(picture.crop(FACE), ink=0, ring=.06)
    img = ROOT / "apps/web/public/img"
    for im, size, name in ((whole, 96, "cube-96.png"), (whole, 240, "cube-240.png"), (tab, 32, "cube-tab-32.png"), (tab, 64, "cube-tab-64.png"), (picture, 180, "cube-touch.png")):
        im.resize((size, size), Image.LANCZOS).save(img / name, optimize=True)
        print((img / name).relative_to(ROOT), size)
    banner(whole)


if __name__ == "__main__":
    main()
