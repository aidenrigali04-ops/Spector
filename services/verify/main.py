"""Entrypoint for hosting (Vercel Services): `main:app`.

The package lives under src/, and the host may not install the project itself, so put src/ on the
path first. Worker processes then import spector_verify under the same name as the app.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))

from spector_verify.app import app

__all__ = ["app"]
