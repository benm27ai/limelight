"""The version must match in const.py, manifest.json and the editor's version.js."""

from __future__ import annotations

import json
import re
from pathlib import Path

from custom_components.limelight.const import VERSION

PKG = Path(__file__).resolve().parent.parent / "custom_components" / "limelight"


def test_versions_agree():
    manifest = json.loads((PKG / "manifest.json").read_text())
    js = (PKG / "frontend" / "app" / "version.js").read_text()
    match = re.search(r"export const VERSION = '([^']+)';", js)
    assert match, "app/version.js must export VERSION"
    assert manifest["version"] == VERSION
    assert match.group(1) == VERSION


async def test_panel_module_url_carries_the_version(hass, setup_integration, panel_mocks):
    """The editor learns the running version from limelight-panel.js?v=..."""
    register, _remove = panel_mocks
    url = register.call_args.kwargs["module_url"]
    assert url.endswith(f"limelight-panel.js?v={VERSION}")
