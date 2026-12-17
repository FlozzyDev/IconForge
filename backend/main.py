"""Command line: trace pictures to SVG, remove backgrounds, or start the web page.

    python -m backend.main trace logo.png --remove-background
    python -m backend.main study logo.png        then edit work/logo/recipe.json
    python -m backend.main build logo
    python -m backend.main serve
"""
import argparse
from pathlib import Path

from PIL import Image


def trace_command(args):
    from backend.clean_svg import trace

    settings = {key: getattr(args, key) for key in ("max_colors", "detail", "tolerance") if getattr(args, key) is not None}
    args.out.mkdir(parents=True, exist_ok=True)
    for path in args.images:
        image = Image.open(path)
        if args.remove_background:
            from backend.background_remover.processor import remove_background

            image = remove_background(image, args.remove_background)
        target = args.out / f"{path.stem}.svg"
        target.write_text(trace(image, **settings), encoding="utf-8", newline="\n")
        print(target)


def cutout_command(args):
    from backend.background_remover.processor import remove_background_file

    for path in args.images:
        print(remove_background_file(path, args.out, args.model))


def summary(path, report):
    path = path.relative_to(Path.cwd()) if path.is_relative_to(Path.cwd()) else path
    print(f"{path}: {report['paths'] + report['shapes']} shapes, {report['nodes']} nodes, "
          f"{report['bytes'] / 1024:.0f} KB, likeness {report['ssim']:.3f}, {len(report['palette'])} colours")
    first = report["first"]
    if first["nodes"] != report["nodes"]:
        print(f"  first build: {first['nodes']} nodes, likeness {first['ssim']:.3f}")


def study_command(args):
    from backend.clean_svg import study

    summary(*study.start(args.image, args.name, args.remove_background))


def build_command(args):
    from backend.clean_svg import study

    summary(*study.build(args.name))


def look_command(args):
    from backend.clean_svg import study

    path = study.close_up(args.name, args.box)
    print(path.relative_to(Path.cwd()) if path.is_relative_to(Path.cwd()) else path)


def main(argv=None):
    parser = argparse.ArgumentParser(prog="iconforge", description=__doc__.splitlines()[0])
    commands = parser.add_subparsers(dest="command", required=True)

    one = commands.add_parser("trace", help="pictures to SVG")
    one.add_argument("images", nargs="+", type=Path)
    one.add_argument("-o", "--out", type=Path, default=Path("output/svg"))
    one.add_argument("--remove-background", nargs="?", const="best", choices=["best", "fast"],
                     help="cut the subject out first (best or fast model)")
    one.add_argument("--max-colors", type=int, help="most colours to keep (default 12)")
    one.add_argument("--detail", type=float, help="higher drops more faint patches (default 8, 0 keeps all)")
    one.add_argument("--tolerance", type=float, help="how far a curve may stray, in pixels (default 0.5)")
    one.set_defaults(run=trace_command)

    two = commands.add_parser("cutout", help="remove backgrounds, write transparent PNGs")
    two.add_argument("images", nargs="+", type=Path)
    two.add_argument("-o", "--out", type=Path, default=Path("output/background_removed"))
    two.add_argument("--model", default="best", choices=["best", "fast"])
    two.set_defaults(run=cutout_command)

    study = commands.add_parser("study", help="start work/<name>/ for a picture: recipe, SVG, look.png, report")
    study.add_argument("image", type=Path)
    study.add_argument("--name")
    study.add_argument("--remove-background", nargs="?", const="best", choices=["best", "fast"],
                       help="cut the subject out first (best or fast model)")
    study.set_defaults(run=study_command)

    build = commands.add_parser("build", help="trace work/<name>/ again from its recipe.json")
    build.add_argument("name")
    build.set_defaults(run=build_command)

    look = commands.add_parser("look", help="close-up of one area of work/<name>/, source beside result")
    look.add_argument("name")
    look.add_argument("box", nargs=4, type=float, metavar=("X1", "Y1", "X2", "Y2"))
    look.set_defaults(run=look_command)

    three = commands.add_parser("serve", help="start the web page")
    three.set_defaults(run=lambda args: __import__("backend.api.app", fromlist=["serve"]).serve())

    args = parser.parse_args(argv)
    args.run(args)


if __name__ == "__main__":
    main()
