from pathlib import Path
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.staticfiles import StaticFiles

from backend.api.routes import images, work


def create_app() -> FastAPI:
    app = FastAPI(title="IconForge API", version="0.1.0")

    # Only answer when addressed as this machine, so another site cannot reach it under its own name.
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=["localhost", "127.0.0.1", "testserver"])
    app.add_middleware(
        CORSMiddleware,
        allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.include_router(work.router, prefix="/api/work", tags=["work"])
    app.include_router(images.router, prefix="/api", tags=["images"])

    # Serve frontend static files (production build)
    dist_dir = Path(__file__).parent.parent.parent / "frontend" / "dist"
    if dist_dir.exists():
        app.mount("/", StaticFiles(directory=str(dist_dir), html=True), name="web")

    return app


app = create_app()


def serve():
    """Run the API, and the built page if frontend/dist exists."""
    import uvicorn

    print("IconForge at http://localhost:8000")
    uvicorn.run(app, host="127.0.0.1", port=8000)


if __name__ == "__main__":
    serve()
