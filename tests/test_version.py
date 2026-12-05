"""Versions: const.py, manifest.json and the editor's version.js must agree, and
ENGINE_VERSION must move whenever code that needs a restart changes."""

from __future__ import annotations

import hashlib
import json
import re
from pathlib import Path

from custom_components.limelight.const import VERSION

PKG = Path(__file__).resolve().parent.parent / "custom_components" / "limelight"
FINGERPRINT = Path(__file__).resolve().parent / "fixtures" / "engine_fingerprint.json"


def _js_const(name: str) -> str:
    js = (PKG / "frontend" / "app" / "version.js").read_text()
    match = re.search(rf"export const {name} = '([^']+)';", js)
    assert match, f"app/version.js must export {name}"
    return match.group(1)


def _vkey(version: str) -> tuple[int, ...]:
    return tuple(int(part) for part in version.split("."))


def engine_fingerprint() -> str:
    """Hash of everything Home Assistant only picks up after a restart."""
    files = sorted(
        [*PKG.glob("*.py"), PKG / "services.yaml", PKG / "strings.json",
         *PKG.glob("translations/*.json"), PKG / "manifest.json"]
    )
    digest = hashlib.sha256()
    for path in files:
        text = path.read_text()
        if path.name == "const.py":
            text = re.sub(r"^VERSION = .*$", "", text, flags=re.M)
        elif path.name == "manifest.json":
            data = json.loads(text)
            data.pop("version", None)
            text = json.dumps(data, sort_keys=True)
        digest.update(path.relative_to(PKG).as_posix().encode())
        digest.update(b"\0")
        digest.update(text.encode())
    return digest.hexdigest()


def test_versions_agree():
    manifest = json.loads((PKG / "manifest.json").read_text())
    assert manifest["version"] == VERSION
    assert _js_const("VERSION") == VERSION


def test_engine_version_moves_when_engine_files_change():
    stored = json.loads(FINGERPRINT.read_text())
    current = engine_fingerprint()
    assert current == stored["sha256"], (
        "Engine files changed, so this update needs a Home Assistant restart. Set "
        "ENGINE_VERSION in frontend/app/version.js to the new VERSION, and in "
        f"tests/fixtures/engine_fingerprint.json set engine_version to it and sha256 to {current}"
    )
    engine = _js_const("ENGINE_VERSION")
    assert engine == stored["engine_version"]
    assert _vkey(engine) <= _vkey(VERSION)


async def test_panel_module_url_carries_the_version(hass, setup_integration, panel_mocks):
    """The editor learns the running version from limelight-panel.js?v=..."""
    register, _remove = panel_mocks
    url = register.call_args.kwargs["module_url"]
    assert url.endswith(f"limelight-panel.js?v={VERSION}")
