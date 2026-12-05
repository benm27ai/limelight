"""Shared fixtures for the Limelight tests."""

from __future__ import annotations

import sys
from pathlib import Path
from unittest.mock import AsyncMock, patch

import pytest
from pytest_homeassistant_custom_component.common import MockConfigEntry

from homeassistant.setup import async_setup_component

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from custom_components.limelight.const import DOMAIN  # noqa: E402


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    """Let Home Assistant load custom_components/limelight."""


@pytest.fixture
def panel_mocks():
    """The real frontend package is not installed in the test venv.

    Panel registration is mocked and its calls are recorded so tests can
    assert on them.
    """
    with (
        patch(
            "custom_components.limelight.panel_custom.async_register_panel",
            new=AsyncMock(),
        ) as register,
        patch(
            "custom_components.limelight.ha_frontend.async_remove_panel"
        ) as remove,
    ):
        yield register, remove


@pytest.fixture
async def setup_integration(hass, panel_mocks):
    """Set up Limelight with one config entry. Returns the entry."""
    # The frontend and panel_custom dependencies need the HA frontend package,
    # which is not installed here, so mark them as already loaded.
    hass.config.components.add("frontend")
    hass.config.components.add("panel_custom")
    assert await async_setup_component(hass, "http", {})
    entry = MockConfigEntry(domain=DOMAIN, data={}, title="Limelight")
    entry.add_to_hass(hass)
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    return entry


def make_compiled(show_id="s1", **over):
    """A small compiled show with one segment, for storage and engine tests."""
    compiled = {
        "schema": 1,
        "showId": show_id,
        "rev": 1,
        "duration": 1.0,
        "speaker": "media_player.sonos",
        "volume": None,
        "musicOffsetMs": 0,
        "reveal": {
            "a": {"color": "#FF69B4"},
            "b": {"color": "#1E90FF"},
            "rehearsalColor": "#FFD700",
        },
        "lights": ["light.tree"],
        "segments": [
            {
                "id": "seg1",
                "uri": "spotify:track:abc",
                "in": 0,
                "out": 1.0,
                "showStart": 0,
                "dur": 1.0,
                "gapLook": "blackout",
                "cues": [],
            }
        ],
        "health": {"perSecond": [0], "peak": 0, "peakAt": 0, "warnings": []},
    }
    compiled.update(over)
    return compiled


def make_show(show_id="s1", name="Test show", **over):
    show = {
        "schema": 1,
        "id": show_id,
        "name": name,
        "rev": 0,
        "reveal": {
            "a": {"name": "Pink", "color": "#FF69B4"},
            "b": {"name": "Blue", "color": "#1E90FF"},
            "rehearsalColor": "#FFD700",
        },
    }
    show.update(over)
    return show
