"""Replay the editor's real WebSocket messages against the integration.

tests/fixtures/ws_messages.json is recorded from the JavaScript adapter
(frontend/app/hass-api.js) by tests/fixtures/record_ws_messages.mjs. If the
editor and the integration ever disagree on a command name or field, this fails.
"""

from __future__ import annotations

import json
from pathlib import Path

from pytest_homeassistant_custom_component.common import async_mock_service

FIXTURES = Path(__file__).parent / "fixtures"


async def test_editor_messages_are_accepted(hass, hass_ws_client, setup_integration):
    messages = json.loads((FIXTURES / "ws_messages.json").read_text())
    assert len(messages) >= 14

    # The engine will try to drive these; none of them needs to do anything here.
    for domain, service in (
        ("media_player", "play_media"),
        ("media_player", "media_pause"),
        ("media_player", "media_seek"),
        ("media_player", "volume_set"),
        ("media_player", "volume_mute"),
        ("scene", "create"),
        ("scene", "turn_on"),
        ("light", "turn_on"),
        ("light", "turn_off"),
        ("switch", "turn_on"),
        ("switch", "turn_off"),
    ):
        async_mock_service(hass, domain, service)
    hass.states.async_set("media_player.living_room", "idle", {})

    client = await hass_ws_client(hass)
    seen_types = set()
    results = {}
    for index, message in enumerate(messages, start=1):
        await client.send_json({"id": index, **message})
        while True:
            reply = await client.receive_json()
            if reply.get("type") == "result" and reply.get("id") == index:
                break
        assert reply["success"], f"{message['type']} was refused: {reply.get('error')}"
        seen_types.add(message["type"])
        results.setdefault(message["type"], reply["result"])

    assert seen_types == {
        "limelight/engine/subscribe",
        "limelight/shows/save",
        "limelight/shows/list",
        "limelight/shows/get",
        "limelight/shows/delete",
        "limelight/history/list",
        "limelight/history/get",
        "limelight/history/deleted",
        "limelight/engine/start",
        "limelight/engine/stop",
        "limelight/engine/reveal_now",
        "limelight/engine/nudge",
        "limelight/engine/status",
        "limelight/keeper/create",
        "limelight/keeper/status",
        "limelight/keeper/set",
        "limelight/keeper/clear",
    }

    # Shapes the editor relies on.
    assert results["limelight/shows/save"]["rev"] >= 1
    assert results["limelight/shows/get"]["id"] == "sh_fixture"
    assert results["limelight/keeper/create"]["path"].startswith("/api/limelight/keeper/")
    assert set(results["limelight/keeper/status"]) >= {"sealed", "sealedAt", "hasLink"}
    status = results["limelight/engine/status"]
    assert set(status) >= {"state", "show_id", "rehearsal", "segment_index", "t", "ts", "lock", "nudge_ms", "message"}
    assert results["limelight/engine/start"]["ok"] is True
    # Nothing the editor can ask for ever carries the sealed choice.
    assert "choice" not in json.dumps(results)

    await hass.async_block_till_done()
