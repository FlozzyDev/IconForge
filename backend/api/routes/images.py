"""The input folder: list it, show a picture from it, add one to it."""
import io

from fastapi import APIRouter, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from PIL import Image

from backend.api.dependencies import get_input_dir, safe_filename

router = APIRouter()
TYPES = {".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp", ".bmp": "image/bmp"}
LARGEST = 40 * 1024 * 1024


@router.get("/images/input")
async def list_input():
    folder = get_input_dir()
    found = []
    for path in sorted(folder.iterdir()) if folder.exists() else []:
        if path.is_file() and path.suffix.lower() in TYPES:
            try:
                with Image.open(path) as image:
                    width, height = image.size
            except Exception:
                continue
            found.append({"filename": path.name, "width": width, "height": height})
    return found


@router.get("/images/input/{filename}")
async def show_input(filename: str):
    path = get_input_dir() / safe_filename(filename)
    if not path.is_file() or path.suffix.lower() not in TYPES:
        raise HTTPException(status_code=404, detail="Image not found")
    return FileResponse(path, media_type=TYPES[path.suffix.lower()])


@router.post("/upload")
async def upload(file: UploadFile = File(...)):
    """Save a picture into the input folder as PNG."""
    contents = await file.read(LARGEST + 1)
    if len(contents) > LARGEST:
        raise HTTPException(status_code=400, detail="That file is over 40 MB.")
    try:
        image = Image.open(io.BytesIO(contents))
        image.load()
    except Exception:
        raise HTTPException(status_code=400, detail="That file is not a picture this can read.")
    stem = safe_filename(file.filename or "upload").rsplit(".", 1)[0] or "upload"
    folder = get_input_dir()
    folder.mkdir(parents=True, exist_ok=True)
    target = folder / f"{stem}.png"
    image.convert("RGBA").save(target)
    return {"filename": target.name, "width": image.width, "height": image.height}
