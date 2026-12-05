"""Setup, unload, services and basic WebSocket behaviour."""

from custom_components.limelight.const import DOMAIN, VERSION
from homeassistant.config_entries import ConfigEntryState
from homeassistant import config_entries, data_entry_flow


async def test_setup_and_unload(hass, setup_integration, panel_mocks):
    register, remove = panel_mocks
    entry = setup_integration
    assert entry.state is ConfigEntryState.LOADED
    register.assert_awaited_once()
    kwargs = register.await_args.kwargs
    assert kwargs["webcomponent_name"] == "limelight-panel"
    assert kwargs["frontend_url_path"] == "limelight"
    assert kwargs["module_url"] == f"/limelight_static/limelight-panel.js?v={VERSION}"
    assert kwargs["embed_iframe"] is False and kwargs["require_admin"] is False

    assert await hass.config_entries.async_unload(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.NOT_LOADED
    remove.assert_called_once_with(hass, "limelight")
    assert not hass.services.has_service(DOMAIN, "start")

    # Reload: panel registers again, routes are not registered twice.
    assert await hass.config_entries.async_setup(entry.entry_id)
    await hass.async_block_till_done()
    assert entry.state is ConfigEntryState.LOADED
    assert register.await_count == 2


async def test_services_exist(hass, setup_integration):
    for name in ("start", "stop", "reveal_now", "nudge"):
        assert hass.services.has_service(DOMAIN, name)


async def test_nudge_service_and_stop_when_idle(hass, setup_integration):
    await hass.services.async_call(DOMAIN, "nudge", {"delta_ms": 40}, blocking=True)
    assert hass.data[DOMAIN]["engine"].nudge_ms == 40
    await hass.services.async_call(DOMAIN, "stop", {}, blocking=True)
    assert hass.data[DOMAIN]["engine"].state == "idle"


async def test_start_service_unknown_show_errors(hass, setup_integration):
    import pytest
    from homeassistant.exceptions import HomeAssistantError

    with pytest.raises(HomeAssistantError):
        await hass.services.async_call(DOMAIN, "start", {"show_id": "nope"}, blocking=True)


async def test_ws_status_and_subscribe(hass, setup_integration, hass_ws_client):
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": "limelight/engine/status"})
    resp = await client.receive_json()
    assert resp["success"]
    assert resp["result"]["state"] == "idle"
    assert set(resp["result"]) >= {
        "state", "show_id", "rehearsal", "segment_index", "t", "ts", "lock", "nudge_ms", "message"
    }

    await client.send_json({"id": 2, "type": "limelight/engine/subscribe"})
    first = await client.receive_json()
    assert first["success"]
    event = await client.receive_json()
    assert event["type"] == "event" and event["event"]["state"] == "idle"

    await client.send_json({"id": 3, "type": "limelight/engine/nudge", "delta_ms": -25})
    seen_result = None
    for _ in range(3):
        msg = await client.receive_json()
        if msg["id"] == 3 and msg["type"] == "result":
            seen_result = msg
            break
    assert seen_result["result"] == {"nudge_ms": -25}

    await client.send_json({"id": 4, "type": "unsubscribe_events", "subscription": 2})
    for _ in range(5):
        msg = await client.receive_json()
        if msg["id"] == 4:
            assert msg["success"]
            break
    assert hass.data[DOMAIN]["engine"]._listeners == []


async def test_ws_start_missing_show(hass, setup_integration, hass_ws_client):
    client = await hass_ws_client(hass)
    await client.send_json({"id": 1, "type": "limelight/engine/start", "show_id": "nope"})
    resp = await client.receive_json()
    assert not resp["success"]
    assert resp["error"]["code"] == "cannot_start"


async def test_config_flow_single_instance(hass, setup_integration):
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert result["type"] is data_entry_flow.FlowResultType.ABORT
    assert result["reason"] == "single_instance_allowed"


async def test_config_flow_creates_entry(hass):
    hass.config.components.update({"frontend", "panel_custom", "http", "websocket_api"})
    result = await hass.config_entries.flow.async_init(DOMAIN, context={"source": config_entries.SOURCE_USER})
    assert result["type"] is data_entry_flow.FlowResultType.FORM
    from unittest.mock import patch

    with patch("custom_components.limelight.async_setup_entry", return_value=True):
        result = await hass.config_entries.flow.async_configure(result["flow_id"], {})
    assert result["type"] is data_entry_flow.FlowResultType.CREATE_ENTRY
    assert result["title"] == "Limelight"
