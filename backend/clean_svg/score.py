"""Score an SVG against the picture it was made from: how big it is, and how close it looks.

    python -m backend.clean_svg.score picture.png drawing.svg
"""
import re
import sys
from pathlib import Path

import numpy as np
import resvg_py
from PIL import Image
from skimage.metrics import structural_similarity

# How many numbers each path command takes; one anchor point per group.
PARAMS = {"M": 2, "L": 2, "H": 1, "V": 1, "C": 6, "S": 4, "Q": 4, "T": 2, "A": 7}
TOKEN = re.compile(r"([MLHVCSQTAZmlhvcsqtaz])|(-?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?)")
PATH_D = re.compile(r'<path\b[^>]*?\sd="([^"]*)"', re.S)
GREY = 128


def count_nodes(d):
    """Anchor points in one path's d attribute."""
    nodes, command, numbers = 0, None, 0
    for letter, number in TOKEN.findall(d):
        if letter:
            if command in PARAMS:
                nodes += numbers // PARAMS[command]
            command, numbers = letter.upper(), 0
        else:
            numbers += 1
    if command in PARAMS:
        nodes += numbers // PARAMS[command]
    return nodes


def shape_counts(svg_text):
    paths = PATH_D.findall(svg_text)
    simple = len(re.findall(r"<(?:circle|ellipse|rect)\b", svg_text))
    # A circle, ellipse or rectangle is edited by four handles, so it counts as four.
    return {"paths": len(paths), "shapes": simple, "nodes": sum(count_nodes(d) for d in paths) + 4 * simple}


def render(svg_path, size):
    data = resvg_py.svg_to_bytes(svg_path=str(svg_path), width=size[0], height=size[1])
    import io
    return Image.open(io.BytesIO(bytes(data))).convert("RGBA").resize(size)


def over_grey(image):
    """RGBA on mid grey, so both a white and a black drawing show up against the background."""
    rgba = np.asarray(image.convert("RGBA"), dtype=np.float32)
    alpha = rgba[..., 3:4] / 255
    return rgba[..., :3] * alpha + GREY * (1 - alpha)


def score(picture_path, svg_path):
    picture = Image.open(picture_path).convert("RGBA")
    text = Path(svg_path).read_text(encoding="utf-8")
    drawn = render(svg_path, picture.size)
    a, b = over_grey(picture), over_grey(drawn)
    diff = float(np.abs(a - b).mean() / 255 * 100)
    ssim = float(structural_similarity(a, b, channel_axis=2, data_range=255))
    return {**shape_counts(text), "bytes": len(text.encode("utf-8")), "diff_pct": round(diff, 2), "ssim": round(ssim, 4)}


if __name__ == "__main__":
    print(score(sys.argv[1], sys.argv[2]))
