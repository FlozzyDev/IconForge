"""Trace every picture in bench/images with VTracer (its defaults) and with IconForge, and print the scores.

    python -m bench.compare [name ...]

Needs the bench dependency group: uv sync --group bench
"""
import sys
import time
from pathlib import Path

import vtracer

from backend.clean_svg import trace
from backend.clean_svg.score import score

IMAGES, OUT = Path("bench/images"), Path("bench/out")


def with_vtracer(picture, target):
    vtracer.convert_image_to_svg_py(str(picture), str(target))


def with_iconforge(picture, target):
    target.write_text(trace(picture), encoding="utf-8", newline="\n")


def main(names):
    OUT.mkdir(parents=True, exist_ok=True)
    totals = {}
    print(f"{'picture':10} {'tracer':10} {'shapes':>6} {'nodes':>7} {'KB':>6} {'likeness':>8} {'sec':>5}")
    for picture in sorted(IMAGES.glob("*.png")):
        if names and picture.stem not in names:
            continue
        for tracer, run in (("vtracer", with_vtracer), ("iconforge", with_iconforge)):
            target = OUT / f"{picture.stem}.{tracer}.svg"
            start = time.time()
            run(picture, target)
            seconds = time.time() - start
            found = score(picture, target)
            shapes = found["paths"] + found["shapes"]
            print(f"{picture.stem:10} {tracer:10} {shapes:6} {found['nodes']:7} {found['bytes'] / 1024:6.0f} {found['ssim']:8.3f} {seconds:5.1f}")
            total = totals.setdefault(tracer, [0, 0, 0, 0.0, 0])
            for i, value in enumerate((shapes, found["nodes"], found["bytes"], found["ssim"], 1)):
                total[i] += value
    for tracer, (shapes, nodes, size, likeness, count) in totals.items():
        print(f"{'all':10} {tracer:10} {shapes:6} {nodes:7} {size / 1024:6.0f} {likeness / count:8.3f}")


if __name__ == "__main__":
    main(sys.argv[1:])
