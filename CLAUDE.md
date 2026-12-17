# IconForge

Turns a picture into a clean SVG: few shapes, few points, stacked in layers that can be edited.
Optional background removal first. Python backend, React page, command line.

Git Bash on Windows, or any shell. Run everything from the repo root with the project's Python
(`.venv/Scripts/python.exe` on Windows, `.venv/bin/python` elsewhere), written `python` below.

## When someone asks for an SVG of a picture

The tracer does the geometry. You make the calls it cannot: what in the picture matters.

1. `python -m backend.main study <picture>` makes `work/<name>/` with `source.png`, `recipe.json`,
   the first `<name>.svg`, `look.png` and `report.json`, and prints the totals.
   If the picture still has its background and they want it gone, run
   `python -m backend.main cutout <picture>` first and study the PNG it writes.
2. Read `work/<name>/look.png`: the source on the left, the SVG on the right, on a grid labelled
   in source pixels. Read `report.json`: nodes, likeness (`ssim`, 1 is identical), each colour with
   the shapes and nodes it cost, and the ten heaviest shapes.
3. For anything small, look closer: `python -m backend.main look <name> x1 y1 x2 y2` writes a
   close-up of that box. Always check lettering, eyes, hands and other small features this way.
4. Edit `work/<name>/recipe.json` (`docs/recipe.md` has every field), then
   `python -m backend.main build <name>` and look again. Two or three rounds is usual.
5. Tell the person where the SVG is, the totals, and what you changed and why, in a few lines.

## What to decide

- **Colours.** Count the colours a designer would have used. Shading, soft edges and compression
  add false ones. Lower `max_colors`, raise `color_merge`, or write the `palette` yourself from the
  colours in `report.json`. A colour that costs many shapes and reads as shading of another is the
  first to go.
- **Outlines.** A drawn outline often comes out as two or three near-blacks, or as a dark grey or
  brown where the artist meant black. Keep one of them in `palette`, and when it should be darker
  or pure black, map it in `recolor`. Check a close-up: the outline should be one colour, of even
  width, with no lighter fringe along it.
- **Texture.** Fur, grain, brush marks and banded shading turn into many small shapes that add
  nodes and no meaning. Put a `flatten` box over each such area. Use `drop` for a single patch.
  Raise `detail` for the whole picture only when the texture is everywhere.
- **What must survive.** Lettering, faces and small marks that carry meaning go in `keep`.
- **What is noise.** Specks and stray patches go in `drop`.
- **The cut-out's edge.** Look at a close-up of the silhouette's edge. A pale rim or slivers of a
  light colour outside the outline are left over from background removal: set `trim_edge` to the
  rim's width (1 to 3).
- **How simple.** Colours come first: a tighter palette removes whole shapes and keeps the rest
  exact. Then raise `detail` and `tolerance` a step at a time while the right side of `look.png`
  still looks like the picture, with smooth outlines where the source has them. Stop when a
  feature someone would miss disappears. Fewer nodes is the goal; a lost eye is not worth fifty
  of them.
- **Limits.** Keep `tolerance` at 1.0 or under and `detail` at 25 or under: past those, outlines
  wobble and shapes break up, and the SVG stops looking drawn. Keep likeness within about 0.06 of
  the first build unless the person asked for a looser, more stylised result; if a round costs
  more than that, undo part of it. Note the first build's totals before you change anything.
  A `recolor` lowers likeness on purpose, since the picture never had that colour: judge the shapes
  with the build before you added it, and say how much of the drop is the new colour.
- **Names.** Name the main parts in `names` so the layers mean something in an editor.
- **Whether to trace at all.** A photograph or a soft gradient does not become a clean SVG. Say so
  and offer WebP instead of handing over thousands of shapes.

Do not write path data yourself, and do not edit the SVG by hand: change the recipe and build.

## How the tracer works

`backend/clean_svg/`:

| File | What it does |
|---|---|
| `regions.py` | Enlarges the picture, picks its colours, gives each pixel a colour, merges areas too small or faint to keep, and stacks the rest largest first. Each shape has its holes filled, because what sits in a hole is drawn on top. |
| `curves.py` | Fits each outline with lines and cubic curves, each as long as the tolerance allows. Rounded-off corners are sharpened back to a point. |
| `__init__.py` | `trace(image, recipe)`: runs the steps, writes circles and ellipses as such, returns the SVG text. |
| `score.py` | Counts nodes and measures likeness against the source. |
| `study.py` | The `work/<name>/` folder: build, `look.png`, `report.json`. |
| `assistant.py` | Runs a request typed on the page as a Claude Code session limited to one `work/<name>/` folder, and keeps the undo copies. |

Elsewhere: `backend/background_remover/` (two models through rembg, on the graphics card when
CUDA loads), `backend/api/` (FastAPI routes for the page), `frontend/` (React, Vite, plain CSS),
`bench/` (test pictures and the comparison script), `tests/` (`python -m unittest discover tests`).

## Rules

- Nothing here calls a model API. The judgement comes from the Claude Code session reading pictures.
- `build` replaces any edits the person made by hand on the page (`report.json` has `"edited": true` when there are some). Say so before building over them; Undo on the page brings them back.
- The same picture and recipe always give the same SVG.
- Sizes in settings and recipes are pixels of the source picture.
- Keep docs and command output plain and short.
