"""Draw the icon and the logo of the card, in the style of EV Charge Control and Automation Pause.

Flat shapes on a transparent background: a green and a grey arc with round ends around a
dark-teal symbol (here a gauge needle that points at the gap between the arcs). Drawn 8x
larger, then scaled down for smooth edges. Needs Pillow (dev only): python tools/make_icons.py
"""
from __future__ import annotations

import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

GREEN = (46, 158, 79, 255)
GREY = (150, 163, 168, 255)
TEAL = (11, 106, 133, 255)
CLEAR = (0, 0, 0, 0)
OUT = Path(__file__).resolve().parent.parent / "images"
S = 8                     # supersampling factor
BASE = 512                # design grid, as the sibling icons


def _arc(d: ImageDraw.ImageDraw, c, r, start, end, width, color):
    """Arc with round ends; angles in degrees, clockwise from 3 o'clock (Pillow's convention)."""
    cx, cy = c
    d.arc([cx - r, cy - r, cx + r, cy + r], start, end, fill=color, width=width)
    for a in (start, end):
        x = cx + (r - width / 2) * math.cos(math.radians(a))
        y = cy + (r - width / 2) * math.sin(math.radians(a))
        d.ellipse([x - width / 2, y - width / 2, x + width / 2, y + width / 2], fill=color)


def _dot(d, c, r, color):
    d.ellipse([c[0] - r, c[1] - r, c[0] + r, c[1] + r], fill=color)


def _needle(d, c, angle, length, base, tip, color):
    """Tapered needle from c toward angle, with a round tip."""
    ux, uy = math.cos(math.radians(angle)), math.sin(math.radians(angle))
    nx, ny = -uy, ux
    end = (c[0] + ux * length, c[1] + uy * length)
    d.polygon(
        [
            (c[0] + nx * base, c[1] + ny * base),
            (end[0] + nx * tip, end[1] + ny * tip),
            (end[0] - nx * tip, end[1] - ny * tip),
            (c[0] - nx * base, c[1] - ny * base),
        ],
        fill=color,
    )
    _dot(d, end, tip, color)


def icon(size: int) -> Image.Image:
    k = size * S / BASE
    im = Image.new("RGBA", (size * S, size * S), CLEAR)
    d = ImageDraw.Draw(im)
    p = lambda v: v * k  # noqa: E731

    # Gauge ring, as EV Charge Control: long green arc, short grey arc on the right.
    c, r, w = (p(256), p(268)), p(238), int(p(60))
    _arc(d, c, r, 128, 302, w, GREEN)
    _arc(d, c, r, 326, 408, w, GREY)

    # Needle: it points at the gap between the arcs, where the value is.
    _needle(d, c, 314, p(152), p(42), p(14), TEAL)
    _dot(d, c, p(64), TEAL)
    _dot(d, c, p(22), CLEAR)
    return im.resize((size, size), Image.LANCZOS)


def logo(width: int = 250, height: int = 100) -> Image.Image:
    im = Image.new("RGBA", (width * S, height * S), CLEAR)
    mark = icon(height).resize((height * S, height * S), Image.LANCZOS)
    im.alpha_composite(mark, (0, 0))
    d = ImageDraw.Draw(im)
    font = None
    for name in ("segoeuisb.ttf", "seguisb.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf"):
        try:
            font = ImageFont.truetype(name, round(height * 0.19) * S)
            break
        except OSError:
            continue
    font = font or ImageFont.load_default()
    x = round(height * 1.06) * S
    d.text((x, round(height * 0.26) * S), "Arc Gauge", fill=TEAL, font=font)
    d.text((x, round(height * 0.52) * S), "Card", fill=GREEN, font=font)
    return im.resize((width, height), Image.LANCZOS)


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    icon(256).save(OUT / "icon.png", optimize=True)
    icon(512).save(OUT / "icon@2x.png", optimize=True)
    logo().save(OUT / "logo.png", optimize=True)
    logo(500, 200).save(OUT / "logo@2x.png", optimize=True)
    print("written:", *(OUT / n for n in ("icon.png", "icon@2x.png", "logo.png", "logo@2x.png")))
