"""Background removal with one of two models, run through rembg (ONNX Runtime)."""
from pathlib import Path

from PIL import Image

MODELS = {
    "best": {"name": "bria-rmbg", "label": "Best", "note": "Cleanest edges. About 1 GB, downloaded on first use."},
    "fast": {"name": "isnet-general-use", "label": "Fast", "note": "Good on simple subjects. About 170 MB."},
}
DEFAULT_MODEL = "best"
# Without this the large model reallocates its memory arena on every run and takes seconds.
GPU_OPTIONS = {"arena_extend_strategy": "kSameAsRequested"}
_sessions = {}


def start(model):
    """A rembg session for the model, on the graphics card when its CUDA libraries load."""
    import onnxruntime as ort
    import rembg

    on_gpu = "CUDAExecutionProvider" in ort.get_available_providers()
    if on_gpu:
        try:
            ort.preload_dlls()  # the CUDA and cuDNN libraries installed beside onnxruntime-gpu
        except Exception:
            on_gpu = False
    session = rembg.new_session(MODELS[model]["name"])
    if on_gpu and "CUDAExecutionProvider" in session.inner_session.get_providers():
        # rembg picks the providers itself and takes no options, so set them afterwards.
        session.inner_session.set_providers(["CUDAExecutionProvider", "CPUExecutionProvider"], [GPU_OPTIONS, {}])
    return session


def running_on(model=DEFAULT_MODEL):
    """"gpu" or "cpu": what the loaded model actually runs on."""
    remove_background(Image.new("RGB", (32, 32)), model)
    return "gpu" if "CUDAExecutionProvider" in _sessions[model].inner_session.get_providers() else "cpu"


def remove_background(image, model=DEFAULT_MODEL):
    """The picture with its background made transparent, as an RGBA image."""
    if model not in MODELS:
        raise ValueError(f"model must be one of {sorted(MODELS)}")
    import rembg

    if model not in _sessions:
        _sessions[model] = start(model)
    return rembg.remove(image.convert("RGBA"), session=_sessions[model]).convert("RGBA")


def remove_background_file(image_path, output_dir, model=DEFAULT_MODEL):
    """Write <name>_cutout.png into output_dir and return its path."""
    image_path, output_dir = Path(image_path), Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    target = output_dir / f"{image_path.stem}_cutout.png"
    with Image.open(image_path) as image:
        remove_background(image, model).save(target)
    return target
