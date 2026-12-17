import threading
from functools import lru_cache
from pathlib import Path

# One heavy job at a time
processing_lock = threading.Lock()


@lru_cache()
def get_project_root() -> Path:
    return Path(__file__).parent.parent.parent


def get_input_dir() -> Path:
    return get_project_root() / "assets" / "input_images"


def safe_filename(filename: str) -> str:
    """The file's own name, with any folders in front of it dropped."""
    return Path(filename).name
