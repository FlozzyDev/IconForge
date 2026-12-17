"""Start IconForge for development: the API on port 8000 and the page, with live reload, on 5173.

    python run.py

To use it without the dev server, build the page once (cd frontend && pnpm build) and run
`python -m backend.main serve`, which serves both on http://localhost:8000.
"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent


def main():
    backend = subprocess.Popen([sys.executable, "-m", "uvicorn", "backend.api.app:app", "--reload"], cwd=ROOT)
    frontend = subprocess.Popen("pnpm dev", cwd=ROOT / "frontend", shell=True)
    print("IconForge: http://localhost:5173")
    try:
        backend.wait()
    except KeyboardInterrupt:
        pass
    finally:
        for process in (backend, frontend):
            process.terminate()


if __name__ == "__main__":
    main()
