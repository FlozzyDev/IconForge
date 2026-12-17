# recipe.json

The decisions for one picture. Every part is optional; an empty `{}` traces with the defaults.
All positions and sizes are in pixels of the source picture, origin top left.

```json
{
  "settings": { "max_colors": 12, "detail": 8, "tolerance": 0.5 },
  "palette": ["#1b1b1f", "#3f8fd6", "#e23b3b", "#ffffff"],
  "recolor": { "#1b1b1f": "#000000" },
  "keep": [{ "box": [130, 38, 153, 64], "why": "the G on the helmet" }],
  "flatten": [{ "box": [60, 200, 180, 300], "why": "fur texture on the belly" }],
  "drop": [{ "at": [41, 187], "why": "compression speck" }],
  "names": [{ "at": [120, 160], "name": "heart" }]
}
```

## settings

| Key | Default | What it does |
|---|---|---|
| `max_colors` | 12 | The most colours to find. Ignored when `palette` is given. |
| `color_merge` | 12 | Colours closer than this are one colour (Lab distance). Raise it to fold shading into its base colour. |
| `detail` | 8 | Drops small, faint patches. A patch goes when its area times (colour distance from its surroundings / 50) squared is under this. 0 keeps all. |
| `tolerance` | 0.5 | How far a curve may stray from the picture's edge. Higher means fewer points and looser shapes. |
| `min_area` | 6 | Areas smaller than this always merge into a neighbour. |
| `min_width` | 1 | Areas thinner than this always merge into a neighbour. |
| `smooth` | 0.7 | How much jagged colour edges are evened out before tracing. |
| `corner_degrees` | 50 | A turn sharper than this is a corner and stays sharp. |
| `grow` | 1 | How far a shape extends under the shapes drawn over it, so no gap shows between them. |
| `trim_edge` | 0 | Shaves this much off the cut-out's edge. For the pale rim a background removal can leave outside an outline, which otherwise turns into slivers. |
| `work_size` | 1024 | The picture is enlarged to this before tracing. |

## palette

The exact colours to use, as hex. Every pixel takes the nearest one. Use it to merge two colours
the tracer kept apart (list one of them), to drop a shading colour, or to set a brand colour exactly.
`report.json` lists the colours of the last build with the shapes and nodes each one cost.

## recolor

Shows one palette colour as another: `{ "#1b1b1f": "#000000" }`. The areas stay exactly where they
were, because pixels are still matched against the palette colour; only the fill written to the SVG
changes. For an outline that should be true black, a faded colour that should be stronger, or a
brand colour that must be exact. Each colour on the left has to be listed in `palette`, so fix the
palette first (copy it from `report.json`).

## keep

Boxes `[x1, y1, x2, y2]` where fine detail matters: lettering, eyes, small marks. Inside a box,
areas a tenth of the usual minimum survive, nothing is dropped for being faint, and edges are
smoothed a third as much.

## flatten

Boxes `[x1, y1, x2, y2]` where texture should go: fur, grain, brush marks, speckle, banded shading.
Areas lying mostly inside a box are judged eight times as strictly by `detail`, so patches close in
colour to their surroundings merge away and the things that stand out stay. Use it where raising
`detail` for the whole picture would cost a face or lettering elsewhere.

## drop

Points `[x, y]`. The area of one colour under each point dissolves into the most similar colour
beside it. For specks, compression noise, and shading that adds shapes without adding meaning.

## names

Points `[x, y]` and a name. The topmost shape at that point gets the name as its `id`, which
is what an editor shows in its layer list.
