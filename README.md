# IconForge

Turns a picture into an SVG you can edit: few shapes, few points, each colour a layer.

**[Project site](https://iconforge.flozzydev.workers.dev)**: every test icon, traced both ways, with the points showing.

Automatic tracers follow every pixel. A small cartoon icon comes out as hundreds of overlapping
shapes and thousands of points, which is slow to open and painful to change. IconForge works the
other way round. It decides which colours and areas matter, merges the rest into their neighbours,
stacks the shapes largest first, and fits each outline with the longest curves that stay within a
tolerance. Circles come out as `<circle>`.

![The page: a picture is traced, Claude Code cleans it up, then the result is compared, zoomed and edited](docs/images/demo.gif)

It runs on your own computer. There is a web page, a command line, and a way to hand the judgement
calls to [Claude Code](https://claude.com/claude-code).

## Results

Nine test icons (`bench/images`, about 250 px each), traced with [VTracer](https://github.com/visioncortex/vtracer)
at its defaults and with IconForge at its defaults:

| Tracer | Points | Shapes | Size | Likeness |
|---|---:|---:|---:|---:|
| VTracer | 46,536 | 5,177 | 3,183 KB | 0.790 |
| IconForge | 8,191 | 749 | 274 KB | 0.880 |

Points are path anchors. Likeness is SSIM between the picture and the rendered SVG, 1.0 being
identical. `python -m bench.compare` reproduces the table.

![Three icons: the picture, VTracer's outlines, IconForge's outlines, IconForge filled](docs/images/compare.png)

VTracer can be tuned down: with stronger filtering it reached about 25,000 points on the same
icons. The gap that remains comes from how the shapes are built, not from a setting.

## Setup

Windows or Linux. Needs Python 3.10 or later, [uv](https://docs.astral.sh/uv/), Node 20 or later and [pnpm](https://pnpm.io/).

```bash
uv sync
cd frontend && pnpm install && pnpm build && cd ..
uv run python -m backend.main serve
```

Open http://localhost:8000.

Background removal uses an NVIDIA graphics card when there is one. `uv sync` installs the CUDA
libraries it needs, so no CUDA toolkit has to be installed, only a current driver. Without a card
it runs on the processor, a good deal slower. Tracing does not use the graphics card.

## The page

![The page: picture left of the divider, SVG with its points on the right](docs/images/app.png)

1. Upload a picture, or pick one you have put in `assets/input_images/`. The nine test icons in
   `bench/images/` are there to try. Choose first whether to keep the background or remove it.
   With **Clean up with Claude Code** on, the trace is followed by a first pass that fixes what
   usually makes a raw trace look off: a pale rim on the cut-out, an uneven outline, texture broken
   into patches, shading colours that add nothing. It takes a minute or two and uses your Claude
   Code plan; Undo goes back to the raw trace. Turn it off to trace only.
2. Drag the divider to compare the picture with the SVG. **Points** shows every anchor and handle,
   **Outlines** the bare shapes. Scroll to zoom in, drag with the Move tool or hold Space to move
   around, press `0` to fit. The big number is the point count, with a bar against the first trace.
3. Simplify:
   - **Colours**, **Simplify**, **Curve tolerance** and **Trim edge** trace again when released.
   - The palette lists each colour with the shapes and points it costs. Remove one and its areas go
     to the nearest colour left.
   - Click a palette swatch to show that colour as another: a brown outline as true black, say. The
     shapes stay where they are.
   - **Smooth texture** (`S`): drag a box over fur, grain or shading that breaks into many small
     shapes. Faint patches inside it merge away; what stands out stays.
   - **Keep detail** (`K`): drag a box over lettering or a small feature that must survive.
   - **Drop area** (`D`): click something that should not be there.
   - **Name layer** (`N`): click a shape and name it. The name becomes its `id` in the SVG.
4. Or type what you want in the Claude Code box (below).
5. Finish by hand with **Edit points** (`A`): click a shape, drag its points and curve handles, press
   Delete to remove the selected point or the whole shape, and change its colour. Ctrl+Z steps back;
   **Save edits** keeps the result.
6. **Undo** steps back through every saved change. Download the SVG, or the PNG or WebP it was traced from.

![Editing the points of one shape](docs/images/edit.png)

Edits made by hand belong to the SVG, not the recipe, so tracing again (a slider, a mark, a request
to Claude Code) replaces them. The page says so before you do, and Undo brings them back. Do the
simplifying first and the hand work last.

## With Claude Code

Sliders cannot tell that a five-pixel mark is a letter, or that two blues are the same shadow. A
person can, and so can Claude Code, which reads pictures.

Each picture gets a folder, `work/<name>/`, holding its `recipe.json`: settings, a fixed palette,
colours to show differently, areas to keep, smooth or drop, layer names. Claude Code looks at the picture beside the current result,
edits the recipe, builds, and looks again. [`CLAUDE.md`](CLAUDE.md) tells it how, and
[`docs/recipe.md`](docs/recipe.md) lists every field.

From the page, the first clean-up pass and the box under the picture each start a Claude Code session that may read the project,
edit that one picture's folder and run the build and close-up commands, nothing else. From a
terminal, open Claude Code in this folder and ask:

```
Make a clean SVG of bench/images/honeyjar.png. Keep the lettering.
```

Either way it needs Claude Code installed and signed in, and uses your plan. The page runs it on Opus;
set `ICONFORGE_MODEL` to `sonnet` for a quicker, cheaper pass, or to `default` for whatever your
Claude Code uses. The tracer itself
never calls a model.

## Command line

```bash
uv run python -m backend.main trace picture.png                # output/svg/picture.svg
uv run python -m backend.main trace folder/ --remove-background
uv run python -m backend.main cutout picture.png               # transparent PNG only
uv run python -m backend.main study picture.png                # start work/picture/
uv run python -m backend.main build picture                    # trace again from its recipe
uv run python -m backend.main look picture 60 40 140 110       # close-up of one area
```

`trace` takes `--max-colors`, `--detail` and `--tolerance`. `--remove-background` takes `best` or `fast`.

## Background removal

| Choice | Model | Download | Use |
|---|---|---|---|
| Best | [RMBG-1.4](https://huggingface.co/briaai/RMBG-1.4) | about 1 GB | Cleanest edges. |
| Fast | [IS-Net](https://github.com/xuebinqin/DIS) general use | about 170 MB | Simple subjects. |

Both run through [rembg](https://github.com/danielgatis/rembg) and are downloaded the first time
they are used. On an RTX 4080 Super a 720 px picture takes about 0.3 s with Best and 0.1 s with Fast.

RMBG-1.4 is published by BRIA AI for non-commercial use; commercial use needs an agreement with
them. Use Fast, or your own cut-outs, if that matters to you.

A cut-out often has a thin pale rim. Traced, it turns into slivers along the outline. **Trim edge**
shaves it off.

## How it works

1. The picture is enlarged to about 1,000 px so thin lines are more than a pixel wide.
2. Colours are found by clustering the flat areas, then close ones are merged.
3. Every pixel takes its nearest colour, with a little smoothing so edges do not stair-step.
4. Areas that are small, thin or faint against their surroundings are merged into the most similar
   neighbour. A small area that contrasts strongly, like an eye highlight, stays.
5. Shapes are stacked largest first with their holes filled, since whatever sits in a hole is drawn
   on top. Each grows slightly under the ones above it, so no gaps show.
6. Each outline is split at its corners and fitted with lines and cubic curves, each made as long as
   the tolerance allows. Corners rounded off by the smoothing are sharpened back to a point.

The code is in `backend/clean_svg/`: `regions.py` for steps 1 to 5, `curves.py` for step 6.

## Limits

- Made for icons, logos and flat illustration. A photograph or a painting with soft gradients
  becomes a posterised version of itself.
- Gradients are traced as bands of flat colour.
- Lettering a few pixels tall needs a keep box, and may still come out blocky.
- A trace takes a second or two.
- Editing by hand moves, removes and recolours what is there. Adding points or drawing new shapes is
  a job for a vector editor.
- The page is for one person on their own machine. It answers only to `localhost`.

## Development

```bash
uv sync --group bench
uv run python -m unittest discover tests
uv run python -m bench.compare
python run.py          # API on 8000, page with live reload on 5173
```

## Licence

MIT. See [LICENSE](LICENSE). The background removal models have their own terms, noted above.
