"""Hands a request typed on the page to a Claude Code session that may change one picture's recipe.

The session runs in the repo, reads CLAUDE.md like any other, and is allowed to read files, edit
inside the picture's work folder, and run this project's build and look commands. Nothing else.
"""
import json
import os
import shutil
import subprocess
import sys
import threading
from pathlib import Path

from backend.clean_svg import study

ROOT = Path(__file__).resolve().parents[2]
MODEL = os.environ.get("ICONFORGE_MODEL", "opus")  # "default" leaves the choice to Claude Code
COMMAND_WIDTH = 110
OUTPUT_LINES = 6
REFUSED = ("requires approval", "require approval", "can't be checked before it runs", "was not granted", "permission")

sessions = {}
running = {}
lock = threading.Lock()


POLISH = """This picture has just been traced with the default settings and nobody has looked at it yet. \
Do the first clean-up pass, so the person starts from an SVG that looks drawn by a professional, not traced by a machine. \
They usually cannot say what is wrong with a raw trace, only that it looks off. The usual causes, in the order worth checking:
1. The edge of the cut-out: a pale rim or slivers outside the outline (trim_edge).
2. The outline: several near-blacks where there should be one colour, or an uneven fringe along it.
3. Texture and shading: fur, grain, soft gradients and compression noise broken into many small patches (flatten, drop, fewer colours).
4. Too many colours: shading tones that cost shapes and add nothing.
5. Small features that broke up: eyes, lettering, fingers (keep).
Look at look.png, then take close-ups of the edge, the face or main feature, and the busiest area before deciding. \
Fix what you find and leave alone what is already clean. Keep the picture's character: do not recolor anything unless a \
colour is plainly a faded version of what was meant, and stay inside the limits in CLAUDE.md. Build and look after each round; \
stop after three rounds at most. Do not name layers in this pass.
When done, say in two or three short plain sentences what you fixed and the totals before and after, then one sentence on \
anything that still looks off and which tool on the page would fix it. The page's tools are called Edit points, \
Keep detail, Smooth texture, Drop area and Name layer, and it has the Colours, Simplify, Curve tolerance and Trim edge \
sliders and palette swatches that can be recoloured or removed. Name no other tool."""


def python_command():
    """How to call this project's Python from the repo root, as the session should type it."""
    try:
        return Path(sys.executable).relative_to(ROOT).as_posix()
    except ValueError:
        return "python"


def allowed_tools(name):
    python = python_command()
    return ["Read", "Glob", "Grep", f"Edit(work/{name}/**)",
            f"Bash({python} -m backend.main build:*)", f"Bash({python} -m backend.main look:*)"]


def request_text(name, text, first):
    if text is None:
        text = POLISH
    if not first:
        return f"From the page, about work/{name}/ again: {text}"
    python = python_command()
    return (
        f"This request comes from the IconForge page, about the picture in work/{name}/. It has been studied "
        f"already: read its look.png, report.json and recipe.json, then follow CLAUDE.md from step 2.\n"
        f"Change only work/{name}/recipe.json. The only commands that will run are "
        f"`{python} -m backend.main build {name}` and `{python} -m backend.main look {name} x1 y1 x2 y2`.\n"
        f"When done, say in two or three short plain sentences what changed and the new totals. The page shows "
        f"your words as plain text: no tables, headings or other markdown.\n\nRequest: {text}"
    )


def lines_from(event):
    """One event of Claude Code's stream as the short lines the page shows."""
    kind = event.get("type")
    if kind == "assistant":
        for block in event["message"]["content"]:
            if block.get("type") == "text" and block["text"].strip():
                yield {"kind": "say", "text": block["text"].strip()}
            elif block.get("type") == "tool_use":
                tool, given = block["name"], block.get("input", {})
                if tool == "Bash":
                    first, *more = given.get("command", "").strip().splitlines() or [""]
                    first = first.replace(f"{python_command()} -m backend.main ", "")
                    yield {"kind": "run", "text": first[:COMMAND_WIDTH] + (" ..." if more or len(first) > COMMAND_WIDTH else "")}
                elif tool in ("Read", "Edit", "Write"):
                    yield {"kind": "do", "text": f'{tool.lower()} {Path(given.get("file_path", "")).name}'}
                else:
                    yield {"kind": "do", "text": f'{tool.lower()} {given.get("pattern", "")}'.strip()}
    elif kind == "user":
        for block in event["message"]["content"]:
            if isinstance(block, dict) and block.get("type") == "tool_result" and block.get("is_error"):
                content = block.get("content")
                text = content if isinstance(content, str) else " ".join(c.get("text", "") for c in content or [] if isinstance(c, dict))
                shown = [line for line in text.splitlines() if line.strip()][:OUTPUT_LINES]
                if any(mark in text for mark in REFUSED):
                    shown = ["not run: the page only lets Claude Code build and look"]
                if shown:
                    yield {"kind": "out", "text": "\n".join(shown)}
    elif kind == "result" and event.get("is_error"):
        yield {"kind": "error", "text": str(event.get("result") or "Claude Code stopped with an error.")}


def snapshot(path):
    """Save the recipe, and the hand-edited SVG if there is one, to work/<name>/undo/. Returns the recipe copy."""
    undo = path / "undo"
    undo.mkdir(exist_ok=True)
    saved = sorted(undo.glob("*.json"))
    target = undo / f"{int(saved[-1].stem) + 1 if saved else 1:04d}.json"
    target.write_bytes((path / "recipe.json").read_bytes())
    if (path / study.EDITED).exists():
        target.with_suffix(".svg").write_bytes((path / study.EDITED).read_bytes())
    return target


def forget(saved):
    """Drop a snapshot that turned out not to be needed."""
    saved.unlink(missing_ok=True)
    saved.with_suffix(".svg").unlink(missing_ok=True)


def undo(name):
    """Put back the last saved recipe, and the hand edits that went with it. False when there is nothing to undo."""
    path = study.folder(name)
    saved = sorted((path / "undo").glob("*.json"))
    if not saved:
        return False
    (path / "recipe.json").write_bytes(saved[-1].read_bytes())
    edited = saved[-1].with_suffix(".svg")
    if edited.exists():
        study.save_edit(name, edited.read_text(encoding="utf-8"))
    else:
        study.build(name)
    forget(saved[-1])
    return True


def undo_count(name):
    return len(list((study.WORK / name / "undo").glob("*.json")))


def stop(name):
    process = running.get(name)
    if process and process.poll() is None:
        process.terminate()
        return True
    return False


def ask(name, text, claude=None):
    """Run one request; `text` None asks for the first clean-up pass. Yields the lines for the page; the last has kind "done"."""
    claude = claude or shutil.which("claude")
    if not claude:
        yield {"kind": "error", "text": "The claude command was not found. Install Claude Code and sign in, then start IconForge again."}
        yield {"kind": "done", "changed": False}
        return
    if not lock.acquire(blocking=False):
        yield {"kind": "error", "text": "Claude Code is still working on the last request."}
        yield {"kind": "done", "changed": False}
        return
    try:
        path = study.folder(name)
        recipe = path / "recipe.json"
        before = recipe.read_bytes()
        saved = snapshot(path)
        command = [claude, "-p", "--output-format", "stream-json", "--verbose", "--allowedTools", *allowed_tools(name)]
        if MODEL != "default":
            command += ["--model", MODEL]
        if sessions.get(name):
            command += ["--resume", sessions[name]]
        process = subprocess.Popen(command, cwd=ROOT, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                   stderr=subprocess.DEVNULL, encoding="utf-8", errors="replace")
        running[name] = process
        process.stdin.write(request_text(name, text, first=not sessions.get(name)))
        process.stdin.close()
        svg = path / f"{name}.svg"
        seen = svg.stat().st_mtime
        for raw in process.stdout:
            try:
                event = json.loads(raw)
            except ValueError:
                continue
            if event.get("type") == "system" and event.get("subtype") == "init":
                sessions[name] = event.get("session_id")
            yield from lines_from(event)
            if svg.stat().st_mtime != seen:
                seen = svg.stat().st_mtime
                yield {"kind": "built"}
        code = process.wait()
        process.stdout.close()
        changed = recipe.read_bytes() != before
        if not changed:
            forget(saved)
        else:
            try:
                study.build(name)
            except Exception as problem:
                recipe.write_bytes(before)
                forget(saved)
                study.build(name)
                changed = False
                yield {"kind": "error", "text": f"The recipe it wrote does not build, so it was put back: {problem}"}
        if code and not changed:
            yield {"kind": "error", "text": "Claude Code stopped before changing anything."}
        yield {"kind": "done", "changed": changed}
    finally:
        running.pop(name, None)
        lock.release()
