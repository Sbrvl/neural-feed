"""Write the OpenAPI document to openapi.json: `uv run python -m neuralfeed.openapi`."""

from __future__ import annotations

import json
from pathlib import Path

from neuralfeed.api import create_app
from neuralfeed.backends import MockBackend
from neuralfeed.settings import Settings


def render() -> str:
    app = create_app(Settings.model_construct(), MockBackend())
    return json.dumps(app.openapi(), indent=2) + "\n"


if __name__ == "__main__":
    Path("openapi.json").write_text(render())
