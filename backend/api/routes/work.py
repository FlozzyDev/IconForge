"""One working folder per picture: start it, read it, change its recipe, download the result."""
import io
import json
import re
import shutil

from fastapi import APIRouter, Depends, Header, HTTPException
from fastapi.responses import FileResponse, Response, StreamingResponse
from PIL import Image
from pydantic import BaseModel
from typing import Optional

from backend.api.dependencies import get_input_dir, processing_lock, safe_filename
from backend.background_remover.processor import MODELS
from backend.clean_svg import assistant, check_recipe, study

router = APIRouter()
NAME = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}")
TOTALS = ("paths", "shapes", "nodes", "bytes", "ssim")


class StartRequest(BaseModel):
    image: str
    cutout: Optional[str] = None


class RecipeRequest(BaseModel):
    recipe: dict


class SvgRequest(BaseModel):
    svg: str


class AskRequest(BaseModel):
    text: str = ""
    polish: bool = False  # the first clean-up pass, with the standing request kept in assistant.POLISH


def from_the_page(x_iconforge: str = Header(default="")):
    """A header only this page sends. Another site cannot add it without the browser asking first."""
    if x_iconforge != "page":
        raise HTTPException(status_code=403, detail="This request must come from the IconForge page.")


def folder(name):
    path = study.WORK / name
    if not NAME.fullmatch(name) or not (path / "source.png").exists():
        raise HTTPException(status_code=404, detail=f"No such picture: {name}")
    return path


def detail(name):
    path = folder(name)
    return {
        "name": name,
        "recipe": json.loads((path / "recipe.json").read_text(encoding="utf-8")),
        "report": json.loads((path / "report.json").read_text(encoding="utf-8")),
        "svg": (path / f"{name}.svg").read_text(encoding="utf-8"),
        "undo": assistant.undo_count(name),
    }


@router.get("/options")
async def options():
    """What the page offers: the background removal models, and the model Claude Code is run with."""
    return {
        "cutouts": [{"id": key, "label": m["label"], "note": m["note"]} for key, m in MODELS.items()],
        "assistant_model": assistant.MODEL,
        "assistant_found": shutil.which("claude") is not None,
    }


@router.get("")
async def list_work():
    """Every picture started so far, newest first, with its totals."""
    found = []
    if study.WORK.exists():
        for path in sorted(study.WORK.iterdir(), key=lambda p: -p.stat().st_mtime):
            report = path / "report.json"
            if NAME.fullmatch(path.name) and report.exists():
                data = json.loads(report.read_text(encoding="utf-8"))
                totals = {key: data[key] for key in TOTALS}
                found.append({"name": path.name, **totals, "first": data.get("first", totals)})
    return found


@router.post("")
async def start(req: StartRequest):
    """Start a picture from the input folder, removing its background first if asked."""
    image_path = get_input_dir() / safe_filename(req.image)
    if not image_path.exists():
        raise HTTPException(status_code=404, detail=f"Image not found: {image_path.name}")
    if req.cutout is not None and req.cutout not in MODELS:
        raise HTTPException(status_code=400, detail=f"cutout must be one of {sorted(MODELS)}")
    name = re.sub(r"[^a-z0-9_-]+", "-", image_path.stem.lower()).strip("-")[:60] or "picture"
    with processing_lock:
        try:
            shutil.rmtree(study.WORK / name, ignore_errors=True)
            study.start(image_path, name, req.cutout)
        except Exception as e:
            raise HTTPException(status_code=500, detail=f"Could not trace: {e}")
    return detail(name)


@router.get("/{name}")
async def read(name: str):
    return detail(name)


@router.put("/{name}/recipe")
async def save_recipe(name: str, req: RecipeRequest):
    """Replace the recipe and trace again. A recipe that does not build is not kept."""
    path = folder(name)
    try:
        check_recipe(req.recipe)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))
    recipe_file = path / "recipe.json"
    before = recipe_file.read_text(encoding="utf-8")
    with processing_lock:
        saved = assistant.snapshot(path)
        recipe_file.write_text(json.dumps(req.recipe, indent=2) + "\n", encoding="utf-8", newline="\n")
        try:
            study.build(name)
        except Exception as e:
            assistant.forget(saved)
            recipe_file.write_text(before, encoding="utf-8", newline="\n")
            study.build(name)
            raise HTTPException(status_code=400, detail=f"That recipe does not build: {e}")
    return detail(name)


@router.put("/{name}/svg")
async def save_svg(name: str, req: SvgRequest):
    """Keep an SVG edited by hand on the page. It stays the result until the picture is traced again."""
    path = folder(name)
    with processing_lock:
        saved = assistant.snapshot(path)
        try:
            study.save_edit(name, req.svg)
        except ValueError as e:
            assistant.forget(saved)
            raise HTTPException(status_code=400, detail=str(e))
    return detail(name)


@router.post("/{name}/undo")
async def undo(name: str):
    """Go back to the recipe before the last change, by hand or by Claude Code."""
    folder(name)
    with processing_lock:
        if not assistant.undo(name):
            raise HTTPException(status_code=400, detail="Nothing to undo.")
    return detail(name)


@router.post("/{name}/ask", dependencies=[Depends(from_the_page)])
def ask(name: str, req: AskRequest):
    """Pass a request to Claude Code; its progress streams back one JSON object per line."""
    folder(name)
    text = None if req.polish else req.text.strip()
    if text is not None and (not text or len(text) > 2000):
        raise HTTPException(status_code=400, detail="Write a request of up to 2000 characters.")
    lines = (json.dumps(line) + "\n" for line in assistant.ask(name, text))
    return StreamingResponse(lines, media_type="application/x-ndjson", headers={"Cache-Control": "no-store"})


@router.post("/{name}/stop", dependencies=[Depends(from_the_page)])
async def stop(name: str):
    folder(name)
    return {"stopped": assistant.stop(name)}




@router.delete("/{name}")
async def remove(name: str):
    assistant.sessions.pop(name, None)
    shutil.rmtree(folder(name))
    return {"deleted": name}


@router.get("/{name}/source.png")
async def source(name: str):
    return FileResponse(folder(name) / "source.png", media_type="image/png", headers={"Cache-Control": "no-store"})


@router.get("/{name}/download/{kind}")
async def download(name: str, kind: str):
    """The SVG, the cut-out PNG, or the cut-out as WebP, as a file to save."""
    path = folder(name)
    if kind == "svg":
        return FileResponse(path / f"{name}.svg", media_type="image/svg+xml", filename=f"{name}.svg")
    if kind == "png":
        return FileResponse(path / "source.png", media_type="image/png", filename=f"{name}.png")
    if kind == "webp":
        buffer = io.BytesIO()
        with Image.open(path / "source.png") as image:
            image.save(buffer, "WEBP", quality=90)
        return Response(buffer.getvalue(), media_type="image/webp",
                        headers={"Content-Disposition": f'attachment; filename="{name}.webp"'})
    raise HTTPException(status_code=404, detail="kind is svg, png or webp")
