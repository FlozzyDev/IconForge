"""A working folder per picture: the source, a recipe to edit, the SVG, and pictures to judge it by.

    work/<name>/source.png    the picture
    work/<name>/recipe.json   the decisions (docs/recipe.md)
    work/<name>/<name>.svg    the result
    work/<name>/look.png      source and result side by side on a pixel grid
    work/<name>/report.json   size, likeness, palette, largest shapes
"""
import json
import re
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

from backend.clean_svg import DEFAULTS, trace
from backend.clean_svg.score import count_nodes, over_grey, render, score

ROOT = Path(__file__).resolve().parents[2]
WORK = ROOT / "work"
LOOK_SIDE = 900
STARTER = {
    "settings": {key: DEFAULTS[key] for key in ("max_colors", "detail", "tolerance")},
    "palette": [],
    "recolor": {},
    "keep": [],
    "flatten": [],
    "drop": [],
    "names": [],
}
ELEMENT = re.compile(r'<(path|circle|ellipse)\b([^>]*)/>')
EDITED = "edited.svg"  # the hand-edited SVG, present only while it is the result


def folder(name):
    path = WORK / name
    if not (path / "source.png").exists():
        raise SystemExit(f"no such picture: {path} (start one with: study <image>)")
    return path


def start(image_path, name=None, cutout=None):
    """Make work/<name>/ from a picture and build it once with the default recipe.

    `cutout` names a background removal model ("best" or "fast") to run on the picture first.
    """
    image_path = Path(image_path)
    name = name or re.sub(r"[^A-Za-z0-9_-]+", "-", image_path.stem).strip("-").lower() or "picture"
    path = WORK / name
    path.mkdir(parents=True, exist_ok=True)
    with Image.open(image_path) as opened:
        image = opened.convert("RGBA")
    if cutout:
        from backend.background_remover.processor import remove_background

        image = remove_background(image, cutout)
    image.save(path / "source.png")
    if not (path / "recipe.json").exists():
        (path / "recipe.json").write_text(json.dumps(STARTER, indent=2) + "\n", encoding="utf-8", newline="\n")
    return build(name)


def gridded(image, corner, span, step):
    """The image on mid grey with a line every `step` source pixels, labelled in source pixels.

    `corner` is the source pixel at the image's top left and `span` how many source pixels wide it is.
    """
    left, top = corner
    zoom = image.width / span
    tile = Image.fromarray(over_grey(image).astype("uint8"))
    draw = ImageDraw.Draw(tile, "RGBA")
    for x in range(-(-left // step) * step, left + span + 1, step):
        at = (x - left) * zoom
        draw.line([(at, 0), (at, tile.height)], fill=(255, 255, 255, 70))
        draw.text((at + 2, 1), str(x), fill=(255, 255, 0, 255))
    for y in range(-(-top // step) * step, top + round(tile.height / zoom) + 1, step):
        at = (y - top) * zoom
        draw.line([(0, at), (tile.width, at)], fill=(255, 255, 255, 70))
        draw.text((2, at + 1), str(y), fill=(255, 255, 0, 255))
    return tile


def look(source, svg_path, target, box=None):
    """Write source | result, enlarged, with grid labels in source pixels. `box` crops first."""
    left, top, right, bottom = box or (0, 0, *source.size)
    span = right - left
    zoom = LOOK_SIDE / max(span, bottom - top)
    size = (round(span * zoom), round((bottom - top) * zoom))
    sharp = max(1, int(np.ceil(zoom)))
    drawn = render(svg_path, tuple(s * sharp for s in source.size))
    first = source.crop((left, top, right, bottom)).resize(size, Image.LANCZOS)
    second = drawn.crop((left * sharp, top * sharp, right * sharp, bottom * sharp)).resize(size, Image.LANCZOS)
    step = next(s for s in (5, 10, 20, 25, 50, 100, 200, 500) if s * zoom >= 45)
    sheet = Image.new("RGB", (size[0] * 2 + 8, size[1]), "white")
    sheet.paste(gridded(first, (left, top), span, step), (0, 0))
    sheet.paste(gridded(second, (left, top), span, step), (size[0] + 8, 0))
    sheet.save(target)


def describe(svg_text):
    """Palette with shape and node counts per colour, and the ten heaviest shapes."""
    colors, heavy = {}, []
    for kind, rest in ELEMENT.findall(svg_text):
        fill = re.search(r'fill="([^"]+)"', rest).group(1)
        d = re.search(r'\sd="([^"]*)"', rest)
        nodes = count_nodes(d.group(1)) if d else 4
        entry = colors.setdefault(fill, {"shapes": 0, "nodes": 0})
        entry["shapes"] += 1
        entry["nodes"] += nodes
        if d:
            first = re.match(r"M([-\d.]+) ([-\d.]+)", d.group(1))
            heavy.append({"fill": fill, "nodes": nodes, "starts_at": [float(first.group(1)), float(first.group(2))]})
    heavy.sort(key=lambda h: -h["nodes"])
    return colors, heavy[:10]


NUMBER = r"-?\d+(?:\.\d+)?"
ALLOWED = {
    "id": re.compile(r'[^"<>]{1,100}'),
    "fill": re.compile(r"#[0-9a-fA-F]{6}"),
    "fill-rule": re.compile(r"evenodd"),
    "d": re.compile(r"[MLCZ0-9 .\-]+"),
    "transform": re.compile(rf"rotate\({NUMBER} {NUMBER} {NUMBER}\)"),
    **{key: re.compile(NUMBER) for key in ("cx", "cy", "r", "rx", "ry")},
}
NEEDED = {"path": {"fill", "d"}, "circle": {"fill", "cx", "cy", "r"}, "ellipse": {"fill", "cx", "cy", "rx", "ry"}}
LARGEST_EDIT = 2_000_000


def check_svg(text, size):
    """Raise ValueError unless `text` is an SVG of the kind the tracer writes, for a picture of `size`."""
    if len(text) > LARGEST_EDIT:
        raise ValueError("The SVG is too large.")
    lines = text.strip().split("\n")
    width, height = size
    head = f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" width="{width}" height="{height}">'
    if len(lines) < 3 or lines[0] != head or lines[-1] != "</svg>":
        raise ValueError("The SVG must keep the picture's size and have at least one shape.")
    for line in lines[1:-1]:
        found = ELEMENT.fullmatch(line)
        if not found:
            raise ValueError("Only path, circle and ellipse elements can be saved.")
        given = re.findall(r' ([a-z-]+)="([^"]*)"', found.group(2))
        if "".join(f' {key}="{value}"' for key, value in given) != found.group(2):
            raise ValueError("A shape has something other than plain attributes.")
        keys = [key for key, _ in given]
        if len(set(keys)) != len(keys) or not NEEDED[found.group(1)] <= set(keys):
            raise ValueError(f"A {found.group(1)} is missing an attribute or repeats one.")
        for key, value in given:
            if key not in ALLOWED or not ALLOWED[key].fullmatch(value):
                raise ValueError(f"A shape has an attribute that cannot be saved: {key}")


def finish(name, text, edited):
    """Write the SVG text as the result for work/<name>/, with look.png and report.json."""
    path = folder(name)
    with Image.open(path / "source.png") as opened:
        source = opened.convert("RGBA")
    svg_path = path / f"{name}.svg"
    svg_path.write_text(text, encoding="utf-8", newline="\n")
    look(source, svg_path, path / "look.png")
    colors, heavy = describe(text)
    report = {**score(path / "source.png", svg_path), "size": list(source.size), "palette": colors,
              "heaviest_shapes": heavy, "edited": edited}
    first = path / "first.json"
    if not first.exists():  # the totals before any decision, to measure every later build against
        first.write_text(json.dumps({key: report[key] for key in ("paths", "shapes", "nodes", "bytes", "ssim")}), encoding="utf-8", newline="\n")
    report["first"] = json.loads(first.read_text(encoding="utf-8"))
    (path / "report.json").write_text(json.dumps(report, indent=1) + "\n", encoding="utf-8", newline="\n")
    return path, report


def build(name):
    """Trace work/<name>/source.png with its recipe; write the SVG, look.png and report.json.

    Edits made by hand are replaced: the recipe is the source of the SVG again."""
    path = folder(name)
    recipe = json.loads((path / "recipe.json").read_text(encoding="utf-8"))
    with Image.open(path / "source.png") as opened:
        text = trace(opened.convert("RGBA"), recipe)
    (path / EDITED).unlink(missing_ok=True)
    return finish(name, text, edited=False)


def save_edit(name, text):
    """Keep an SVG edited by hand as the result for work/<name>/, until the next build."""
    path = folder(name)
    with Image.open(path / "source.png") as opened:
        check_svg(text, opened.size)
    text = text.strip() + "\n"
    (path / EDITED).write_text(text, encoding="utf-8", newline="\n")
    return finish(name, text, edited=True)


def close_up(name, box):
    """Write work/<name>/look-x1-y1-x2-y2.png for one area and return its path."""
    path = folder(name)
    target = path / ("look-" + "-".join(str(int(v)) for v in box) + ".png")
    look(Image.open(path / "source.png"), path / f"{name}.svg", target, tuple(int(v) for v in box))
    return target
