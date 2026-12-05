"""WebSocket commands for the Limelight panel."""

from __future__ import annotations

from typing import Any

import voluptuous as vol

from homeassistant.components import websocket_api
from homeassistant.core import HomeAssistant, callback

from .audio import AudioError, async_speaker_url
from .const import DOMAIN, KEEPER_URL
from .engine import EngineError


def _data(hass: HomeAssistant) -> dict[str, Any] | None:
    return hass.data.get(DOMAIN)


def _not_loaded(connection: websocket_api.ActiveConnection, msg: dict[str, Any]) -> None:
    connection.send_error(msg["id"], "not_loaded", "Limelight is not loaded.")


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    for handler in (
        ws_shows_list,
        ws_shows_get,
        ws_shows_save,
        ws_shows_delete,
        ws_history_list,
        ws_history_get,
        ws_history_deleted,
        ws_engine_start,
        ws_engine_stop,
        ws_engine_reveal_now,
        ws_engine_nudge,
        ws_engine_status,
        ws_engine_subscribe,
        ws_keeper_create,
        ws_keeper_status,
        ws_keeper_set,
        ws_keeper_clear,
        ws_audio_url,
    ):
        websocket_api.async_register_command(hass, handler)


@websocket_api.websocket_command({vol.Required("type"): "limelight/shows/list"})
@websocket_api.async_response
async def ws_shows_list(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    connection.send_result(msg["id"], data["storage"].list_shows())


@websocket_api.websocket_command(
    {vol.Required("type"): "limelight/shows/get", vol.Required("show_id"): str}
)
@websocket_api.async_response
async def ws_shows_get(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    show = data["storage"].get_show(msg["show_id"])
    if show is None:
        connection.send_error(msg["id"], "not_found", "Show not found.")
        return
    connection.send_result(msg["id"], show)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "limelight/shows/save",
        vol.Required("show"): dict,
        vol.Required("compiled"): vol.Any(dict, None),
        # The rev this window last loaded or saved. Needed once the show exists, so a window
        # holding an older copy (another tab, or a page from an older Limelight) cannot
        # silently overwrite newer work.
        vol.Optional("base_rev"): vol.Any(int, None),
        # Keep the version being replaced in the history even if one was kept moments ago.
        vol.Optional("keep_version", default=False): bool,
    }
)
@websocket_api.async_response
async def ws_shows_save(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    show = msg["show"]
    if not isinstance(show.get("id"), str) or not show["id"]:
        connection.send_error(msg["id"], "invalid_format", "Show needs an id.")
        return
    storage = data["storage"]
    current = storage.rev_of(show["id"])
    base_rev = msg.get("base_rev")
    if current is not None and base_rev is None:
        connection.send_error(
            msg["id"],
            "outdated_editor",
            "This Limelight page is out of date. Reload it without the cache "
            "(in Safari: Option-Command-R), then make your change again.",
        )
        return
    if current is not None and base_rev != current:
        connection.send_error(
            msg["id"], "conflict", "This show was saved from another window since you opened it."
        )
        return
    # No await between the check and the save, so two saves cannot interleave.
    rev = await storage.async_save_show(show, msg["compiled"], msg["keep_version"])
    connection.send_result(msg["id"], {"rev": rev})


@websocket_api.websocket_command(
    {vol.Required("type"): "limelight/history/list", vol.Required("show_id"): str}
)
@callback
def ws_history_list(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    connection.send_result(msg["id"], data["storage"].history.versions(msg["show_id"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "limelight/history/get",
        vol.Required("show_id"): str,
        vol.Required("rev"): int,
    }
)
@callback
def ws_history_get(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    doc = data["storage"].history.get(msg["show_id"], msg["rev"])
    if doc is None:
        connection.send_error(msg["id"], "not_found", "That version is no longer kept.")
        return
    connection.send_result(msg["id"], doc)


@websocket_api.websocket_command({vol.Required("type"): "limelight/history/deleted"})
@callback
def ws_history_deleted(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    storage = data["storage"]
    connection.send_result(
        msg["id"], [d for d in storage.history.deleted() if storage.rev_of(d["id"]) is None]
    )


@websocket_api.websocket_command(
    {vol.Required("type"): "limelight/shows/delete", vol.Required("show_id"): str}
)
@websocket_api.async_response
async def ws_shows_delete(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    await data["storage"].async_delete_show(msg["show_id"])
    connection.send_result(msg["id"], {})


@websocket_api.websocket_command(
    {
        vol.Required("type"): "limelight/engine/start",
        vol.Required("show_id"): str,
        vol.Optional("rehearsal", default=False): bool,
        vol.Optional("from_t", default=0): vol.Coerce(float),
    }
)
@websocket_api.async_response
async def ws_engine_start(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    try:
        result = await data["engine"].async_start(
            msg["show_id"], msg["rehearsal"], msg["from_t"]
        )
    except EngineError as err:
        connection.send_error(msg["id"], "cannot_start", str(err))
        return
    connection.send_result(msg["id"], result)


@websocket_api.websocket_command(
    {
        vol.Required("type"): "limelight/engine/stop",
        vol.Optional("house_lights", default=True): bool,
    }
)
@websocket_api.async_response
async def ws_engine_stop(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    await data["engine"].async_stop(msg["house_lights"])
    connection.send_result(msg["id"], {})


@websocket_api.websocket_command({vol.Required("type"): "limelight/engine/reveal_now"})
@websocket_api.async_response
async def ws_engine_reveal_now(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    await data["engine"].async_reveal_now()
    connection.send_result(msg["id"], {})


@websocket_api.websocket_command(
    {vol.Required("type"): "limelight/engine/nudge", vol.Required("delta_ms"): vol.Coerce(float)}
)
@websocket_api.async_response
async def ws_engine_nudge(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    connection.send_result(msg["id"], {"nudge_ms": data["engine"].nudge(msg["delta_ms"])})


@websocket_api.websocket_command({vol.Required("type"): "limelight/engine/status"})
@websocket_api.async_response
async def ws_engine_status(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    connection.send_result(msg["id"], data["engine"].status())


@websocket_api.websocket_command({vol.Required("type"): "limelight/engine/subscribe"})
@websocket_api.async_response
async def ws_engine_subscribe(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    engine = data["engine"]
    msg_id = msg["id"]

    @callback
    def _forward(status: dict[str, Any]) -> None:
        connection.send_message(websocket_api.event_message(msg_id, status))

    connection.subscriptions[msg_id] = engine.subscribe(_forward)
    connection.send_result(msg_id)
    _forward(engine.status())


@websocket_api.websocket_command(
    {vol.Required("type"): "limelight/keeper/create", vol.Required("show_id"): str}
)
@websocket_api.async_response
async def ws_keeper_create(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    storage = data["storage"]
    if storage.get_show(msg["show_id"]) is None:
        connection.send_error(msg["id"], "not_found", "Save the show first.")
        return
    token = await storage.async_create_token(msg["show_id"])
    connection.send_result(msg["id"], {"path": f"{KEEPER_URL}/{token}"})


@websocket_api.websocket_command(
    {vol.Required("type"): "limelight/keeper/status", vol.Required("show_id"): str}
)
@websocket_api.async_response
async def ws_keeper_status(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    connection.send_result(msg["id"], data["storage"].keeper_status(msg["show_id"]))


@websocket_api.websocket_command(
    {
        vol.Required("type"): "limelight/keeper/set",
        vol.Required("show_id"): str,
        vol.Required("choice"): vol.In(["a", "b"]),
    }
)
@websocket_api.async_response
async def ws_keeper_set(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    await data["storage"].async_set_choice(msg["show_id"], msg["choice"])
    connection.send_result(msg["id"], {})


@websocket_api.websocket_command(
    {vol.Required("type"): "limelight/keeper/clear", vol.Required("show_id"): str}
)
@websocket_api.async_response
async def ws_keeper_clear(hass, connection, msg):
    data = _data(hass)
    if not data:
        return _not_loaded(connection, msg)
    await data["storage"].async_clear_choice(msg["show_id"])
    connection.send_result(msg["id"], {})


@websocket_api.websocket_command(
    {vol.Required("type"): "limelight/audio/url", vol.Required("key"): str}
)
@websocket_api.async_response
async def ws_audio_url(hass, connection, msg):
    """The link a speaker uses to play a stored song file."""
    try:
        url = await async_speaker_url(hass, msg["key"])
    except AudioError as err:
        connection.send_error(msg["id"], "not_found", str(err))
        return
    connection.send_result(msg["id"], {"url": url})
