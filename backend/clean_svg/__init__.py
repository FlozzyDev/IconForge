"""Picture to a small layered SVG: `trace(image)` returns the SVG text."""
import re
from html import escape

import cv2
import numpy as np
from PIL import Image
from skimage import measure

from backend.clean_svg import curves, regions

DEFAULTS = {
    "work_size": 1024,      # the picture is enlarged so its long side is at least this
    "max_colors": 12,
    "color_merge": 12.0,    # colours closer than this (Lab distance) are one colour
    "smooth": 0.7,          # the rest are in pixels of the original picture
    "min_area": 6.0,
    "min_width": 1.0,
    "detail": 8.0,          # how faint a small patch may be before it is dropped; 0 keeps all
    "tolerance": 0.5,
    "grow": 1.0,
    "corner_degrees": 50,
    "trim_edge": 0.0,       # shave this much off the cut-out's edge
}

HEX = re.compile(r"#[0-9a-fA-F]{6}")


def number(value, places):
    text = f"{value:.{places}f}".rstrip("0").rstrip(".")
    return "0" if text in ("-0", "") else text


FITTED = {}  # outlines fitted before: a small change to a recipe leaves most of a picture's outlines as they were
REMEMBER = 20000


def outline_d(points, settings, scale, places):
    key = (points.tobytes(), settings["tolerance"], settings["corner_degrees"], scale, places)
    if key not in FITTED:
        if len(FITTED) >= REMEMBER:
            FITTED.clear()
        FITTED[key] = fit_outline(points, settings, scale, places)
    return FITTED[key]


def fit_outline(points, settings, scale, places):
    start, pieces = curves.fit_closed(
        points, settings["tolerance"] * scale, max(3, round(2 * scale)), settings["corner_degrees"])
    xy = lambda p: f"{number(p[0] / scale, places)} {number(p[1] / scale, places)}"
    parts = ["M" + xy(start)]
    if pieces and pieces[-1][0] == "L":
        pieces.pop()  # closing the path draws this line
    for piece in pieces:
        parts.append(piece[0] + " ".join(xy(p) for p in piece[1:]))
    return "".join(parts) + "Z"


def area(points):
    x, y = points[:, 0], points[:, 1]
    return abs(float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1)))) / 2


def round_shape(points, settings, scale, places):
    """A <circle> or <ellipse> element body if the outline is one within the tolerance, else None."""
    if len(points) < 16:
        return None
    (cx, cy), (width, height), angle = cv2.fitEllipse(np.float32(points))
    a, b = width / 2, height / 2
    if min(a, b) < 2 * scale or not 0.9 <= area(points) / (np.pi * a * b) <= 1.1:
        return None  # too small to tell, or a thin arc that merely lies along an ellipse
    turn = np.radians(angle)
    dx, dy = points[:, 0] - cx, points[:, 1] - cy
    u, v = dx * np.cos(turn) + dy * np.sin(turn), -dx * np.sin(turn) + dy * np.cos(turn)
    miss = np.abs(np.hypot(u / a, v / b) - 1) * min(a, b)
    if miss.max() > settings["tolerance"] * scale:
        return None
    n = lambda value: number(value / scale, places)
    if abs(a - b) <= settings["tolerance"] * scale:
        return f'circle cx="{n(cx)}" cy="{n(cy)}" r="{n((a + b) / 2)}"'
    spin = "" if min(angle % 180, 180 - angle % 180) < 0.5 else f' transform="rotate({number(angle, 1)} {n(cx)} {n(cy)})"'
    return f'ellipse cx="{n(cx)}" cy="{n(cy)}" rx="{n(a)}" ry="{n(b)}"{spin}'


def shape_element(mask, corner, settings, scale, places):
    """The SVG element for one shape, without its fill: 'path d="..."', 'circle ...', or None."""
    field = cv2.GaussianBlur(np.pad(mask, 2).astype(np.float32), (0, 0), 1.0)
    outlines = []
    for line in measure.find_contours(field, 0.5):
        points = line[:-1, ::-1] + (corner[1] - 2 + 0.5, corner[0] - 2 + 0.5)
        if len(points) >= 8 and area(points) >= settings["min_area"] * scale * scale / 2:
            outlines.append(points)
    if not outlines:
        return None
    if len(outlines) == 1:
        simple = round_shape(outlines[0], settings, scale, places)
        if simple:
            return simple
    rule = ' fill-rule="evenodd"' if len(outlines) > 1 else ""
    return f'path{rule} d="{"".join(outline_d(points, settings, scale, places) for points in outlines)}"'


def from_hex(text):
    text = text.lstrip("#")
    return [int(text[i : i + 2], 16) for i in (0, 2, 4)]


def is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def check_recipe(recipe):
    """Raise ValueError naming the first thing wrong with a recipe."""
    if not isinstance(recipe, dict):
        raise ValueError("the recipe must be an object")
    unknown = set(recipe) - {"settings", "palette", "recolor", "keep", "flatten", "drop", "names"}
    if unknown:
        raise ValueError(f"unknown recipe parts: {sorted(unknown)}")
    settings = recipe.get("settings", {})
    if not isinstance(settings, dict):
        raise ValueError("settings must be an object")
    for key, value in settings.items():
        if key not in DEFAULTS:
            raise ValueError(f"unknown setting: {key}")
        if not is_number(value) or value < 0:
            raise ValueError(f"{key} must be a number of 0 or more")
    if settings.get("max_colors", 2) < 1 or settings.get("work_size", 64) < 64:
        raise ValueError("max_colors must be at least 1 and work_size at least 64")
    palette = recipe.get("palette", [])
    if not isinstance(palette, list) or not all(isinstance(c, str) and HEX.fullmatch(c) for c in palette):
        raise ValueError('palette must be a list of colours like "#1b1b1f"')
    recolor = recipe.get("recolor", {})
    if not isinstance(recolor, dict) or not all(isinstance(c, str) and HEX.fullmatch(c) for c in [*recolor, *recolor.values()]):
        raise ValueError('recolor must map colours to colours, like {"#33383f": "#000000"}')
    missing = {c.lower() for c in recolor} - {c.lower() for c in palette}
    if missing:
        raise ValueError(f"recolor only changes colours listed in palette; not there: {sorted(missing)}")
    for part, field, length in (("keep", "box", 4), ("flatten", "box", 4), ("drop", "at", 2), ("names", "at", 2)):
        entries = recipe.get(part, [])
        if not isinstance(entries, list):
            raise ValueError(f"{part} must be a list")
        for entry in entries:
            value = entry.get(field) if isinstance(entry, dict) else None
            if not isinstance(value, list) or len(value) != length or not all(is_number(v) for v in value):
                raise ValueError(f'each entry of {part} needs "{field}": {length} numbers')
            if length == 4 and not (value[0] < value[2] and value[1] < value[3]):
                raise ValueError(f"a {part} box is [x1, y1, x2, y2] with x1 < x2 and y1 < y2")
            if part == "names" and not (isinstance(entry.get("name"), str) and entry["name"].strip()):
                raise ValueError('each entry of names needs a "name"')


def trace(image, recipe=None, **overrides):
    """SVG text for a PIL image or a path.

    `recipe` is the optional dictionary described in docs/recipe.md: settings, a fixed palette,
    colours to show differently, boxes whose fine detail to keep or whose texture to flatten,
    points whose area to drop, and names for shapes.
    """
    recipe = recipe or {}
    check_recipe({**recipe, "settings": {**recipe.get("settings", {}), **overrides}})
    settings = {**DEFAULTS, **recipe.get("settings", {}), **overrides}
    if isinstance(image, Image.Image):
        rgba = np.asarray(image.convert("RGBA"))
    else:
        with Image.open(image) as opened:
            rgba = np.asarray(opened.convert("RGBA"))
    height, width = rgba.shape[:2]
    rgb, opaque, scale = regions.prepare(rgba, settings["work_size"], settings["trim_edge"])
    lab = regions.to_lab(rgb)
    if recipe.get("palette"):
        colors = regions.to_lab(np.uint8([[from_hex(c) for c in recipe["palette"]]]))[0]
    else:
        colors = regions.pick_colors(lab, opaque, settings["max_colors"], settings["color_merge"])
    keep = regions.paint_boxes(opaque.shape, [k["box"] for k in recipe.get("keep", [])], scale)
    labels = regions.label_pixels(lab, opaque, colors, settings["smooth"] * scale, keep)
    area_scale = scale * scale
    flatten = regions.paint_boxes(opaque.shape, [f["box"] for f in recipe.get("flatten", [])], scale)
    labels = regions.drop_specks(
        labels, colors, settings["min_area"] * area_scale, settings["min_width"] * scale,
        settings["detail"] * area_scale, keep, flatten)
    labels = regions.remove_at(labels, [d["at"] for d in recipe.get("drop", [])], scale)
    places = 1 if max(width, height) >= 400 else 2
    shapes, shown = regions.stack_shapes(labels, settings["grow"] * scale)
    names = {}
    for entry in recipe.get("names", []):
        x, y = entry["at"]
        row, col = int(y * scale), int(x * scale)
        if 0 <= row < shown.shape[0] and 0 <= col < shown.shape[1] and shown[row, col] >= 0:
            names[int(shown[row, col])] = entry["name"]
    fills = [regions.to_hex(color) for color in colors]
    if recipe.get("recolor"):
        shown_as = {key.lower(): value.lower() for key, value in recipe["recolor"].items()}
        fills = [shown_as.get(listed.lower(), fill) for listed, fill in zip(recipe["palette"], fills)]
    lines = [f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}">']
    for index, (color, mask, corner) in enumerate(shapes):
        element = shape_element(mask, corner, settings, scale, places)
        if element:
            kind, rest = element.split(" ", 1)
            name = f' id="{escape(names[index], quote=True)}"' if index in names else ""
            lines.append(f'<{kind}{name} fill="{fills[color]}" {rest}/>')
    lines.append("</svg>")
    return "\n".join(lines) + "\n"
