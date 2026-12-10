"""Limelight: music-synced light shows for Home Assistant."""

from __future__ import annotations

import logging
from pathlib import Path

import voluptuous as vol

from homeassistant.components import frontend as ha_frontend
from homeassistant.components import panel_custom
from homeassistant.components.http import StaticPathConfig
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, ServiceCall
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers import config_validation as cv

from .const import (
    DOMAIN,
    PANEL_COMPONENT,
    PANEL_URL_PATH,
    SERVICE_NUDGE,
    SERVICE_REVEAL_NOW,
    SERVICE_SCREEN,
    SERVICE_START,
    SERVICE_STOP,
    STATIC_URL,
    VERSION,
    ASSET_URI_PREFIX,
    FILE_URI_PREFIX,
)
from .audio import AudioError, LimelightAudioFileView, LimelightAudioUploadView, valid_key
from .engine import Engine, EngineError
from .hls import LimelightHlsView, LimelightLoopView
from .keeper import LimelightKeeperView
from .storage import LimelightStorage
from .websocket_api import async_register_commands

_LOGGER = logging.getLogger(__name__)

# Things Home Assistant cannot unregister (routes, commands) are registered once.
FLAGS_KEY = f"{DOMAIN}_flags"
FRONTEND_DIR = Path(__file__).parent / "frontend"


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    flags: dict = hass.data.setdefault(FLAGS_KEY, {})

    storage = LimelightStorage(hass)
    await storage.async_load()
    engine = Engine(hass, storage)
    hass.data[DOMAIN] = {"storage": storage, "engine": engine}

    if not flags.get("static"):
        await hass.http.async_register_static_paths(
            [StaticPathConfig(STATIC_URL, str(FRONTEND_DIR), False)]
        )
        flags["static"] = True

    if not flags.get("views"):
        hass.http.register_view(LimelightKeeperView())
        hass.http.register_view(LimelightAudioUploadView())
        hass.http.register_view(LimelightAudioFileView())
        hass.http.register_view(LimelightLoopView())
        hass.http.register_view(LimelightHlsView())
        async_register_commands(hass)
        flags["views"] = True

    if not flags.get("panel"):
        await panel_custom.async_register_panel(
            hass,
            webcomponent_name=PANEL_COMPONENT,
            frontend_url_path=PANEL_URL_PATH,
            sidebar_title="Limelight",
            sidebar_icon="mdi:spotlight-beam",
            module_url=f"{STATIC_URL}/limelight-panel.js?v={VERSION}",
            embed_iframe=False,
            require_admin=False,
            config={},
        )
        flags["panel"] = True

    _async_register_services(hass)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    data = hass.data.pop(DOMAIN, None)
    if data:
        await data["engine"].async_shutdown()
        await data["storage"].history.async_flush()
    for service in (SERVICE_START, SERVICE_STOP, SERVICE_REVEAL_NOW, SERVICE_NUDGE, SERVICE_SCREEN):
        hass.services.async_remove(DOMAIN, service)
    flags = hass.data.get(FLAGS_KEY, {})
    if flags.get("panel"):
        ha_frontend.async_remove_panel(hass, PANEL_URL_PATH)
        flags["panel"] = False
    return True


def _engine(hass: HomeAssistant) -> Engine:
    data = hass.data.get(DOMAIN)
    if not data:
        raise HomeAssistantError("Limelight is not loaded.")
    return data["engine"]


def _async_register_services(hass: HomeAssistant) -> None:
    async def handle_start(call: ServiceCall) -> None:
        try:
            await _engine(hass).async_start(
                call.data["show_id"], call.data["rehearsal"]
            )
        except EngineError as err:
            raise HomeAssistantError(str(err)) from err

    async def handle_stop(call: ServiceCall) -> None:
        await _engine(hass).async_stop(call.data["house_lights"])

    async def handle_reveal_now(call: ServiceCall) -> None:
        await _engine(hass).async_reveal_now()

    async def handle_nudge(call: ServiceCall) -> None:
        _engine(hass).nudge(call.data["delta_ms"])

    async def handle_screen(call: ServiceCall) -> None:
        """Show a video on the TV (looped unless loop is false), black, or close the cast player."""
        tv = _engine(hass).tv
        video = call.data["video"]
        for player in call.data["entity_id"]:
            if video == "off":
                await tv.async_off(player)
                continue
            if video == "black":
                uri = ASSET_URI_PREFIX + "black"
            elif valid_key(video):
                uri = FILE_URI_PREFIX + video
            else:
                raise HomeAssistantError("Limelight does not have that video.")
            try:
                await tv.async_play(player, uri, call.data["loop"])
            except AudioError as err:
                raise HomeAssistantError(str(err)) from err

    hass.services.async_register(
        DOMAIN,
        SERVICE_START,
        handle_start,
        schema=vol.Schema(
            {
                vol.Required("show_id"): str,
                vol.Optional("rehearsal", default=False): bool,
            }
        ),
    )
    hass.services.async_register(
        DOMAIN,
        SERVICE_STOP,
        handle_stop,
        schema=vol.Schema({vol.Optional("house_lights", default=True): bool}),
    )
    hass.services.async_register(
        DOMAIN, SERVICE_REVEAL_NOW, handle_reveal_now, schema=vol.Schema({})
    )
    hass.services.async_register(
        DOMAIN,
        SERVICE_SCREEN,
        handle_screen,
        schema=vol.Schema(
            {
                vol.Required("entity_id"): cv.entity_ids,
                vol.Required("video"): str,
                vol.Optional("loop", default=True): bool,
            }
        ),
    )
    hass.services.async_register(
        DOMAIN,
        SERVICE_NUDGE,
        handle_nudge,
        schema=vol.Schema({vol.Required("delta_ms"): vol.Coerce(float)}),
    )
