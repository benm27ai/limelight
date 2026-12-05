"""Keeper link flow."""

import json
import logging

from custom_components.limelight.const import DOMAIN

from .conftest import make_compiled, make_show


async def _ws(client, _id, payload):
    # Message ids must increase on a connection; the number passed is ignored.
    client._next_id = getattr(client, "_next_id", 0) + 1
    await client.send_json({"id": client._next_id, **payload})
    return await client.receive_json()


async def _save(client, show_id="s1", **show_over):
    r = await _ws(client, 100, {"type": "limelight/shows/save",
                                "show": make_show(show_id, **show_over),
                                "compiled": make_compiled(show_id)})
    assert r["success"]


async def test_keeper_full_flow(hass, setup_integration, hass_ws_client, hass_client_no_auth, caplog):
    caplog.set_level(logging.DEBUG)
    ws = await hass_ws_client(hass)
    http = await hass_client_no_auth()
    await _save(ws)

    st = await _ws(ws, 1, {"type": "limelight/keeper/status", "show_id": "s1"})
    assert st["result"] == {"sealed": False, "sealedAt": None, "hasLink": False}

    created = await _ws(ws, 2, {"type": "limelight/keeper/create", "show_id": "s1"})
    path = created["result"]["path"]
    assert path.startswith("/api/limelight/keeper/")
    st = await _ws(ws, 3, {"type": "limelight/keeper/status", "show_id": "s1"})
    assert st["result"]["hasLink"] is True and st["result"]["sealed"] is False

    page = await http.get(path)
    assert page.status == 200
    text = await page.text()
    assert "Pink" in text and "Blue" in text and "Test show" in text
    assert "http://" not in text and "https://" not in text
    assert "#0D0E13" in text and "#EEECF3" in text
    assert "viewport" in text and "Yes, seal it" in text

    post = await http.post(path, data={"choice": "b"})
    assert post.status == 200
    assert "Sealed" in await post.text()

    st = await _ws(ws, 4, {"type": "limelight/keeper/status", "show_id": "s1"})
    assert st["result"]["sealed"] is True and st["result"]["sealedAt"]
    assert st["result"]["hasLink"] is False
    assert set(st["result"]) == {"sealed", "sealedAt", "hasLink"}

    # token cannot be reused
    assert (await http.get(path)).status == 404
    assert (await http.post(path, data={"choice": "a"})).status == 404
    assert hass.data[DOMAIN]["storage"].get_choice("s1") == "b"

    # Nothing the editor can fetch contains the choice.
    results = [
        await _ws(ws, 10, {"type": "limelight/shows/get", "show_id": "s1"}),
        await _ws(ws, 11, {"type": "limelight/shows/list"}),
        await _ws(ws, 12, {"type": "limelight/engine/status"}),
        await _ws(ws, 13, {"type": "limelight/keeper/status", "show_id": "s1"}),
    ]
    blob = json.dumps(results)
    assert '"choice"' not in blob and "sealed\": true" in blob
    for record in caplog.records:
        if not record.name.startswith("custom_components.limelight"):
            continue  # the test harness logs raw store writes
        text = record.getMessage()
        assert "'choice': 'b'" not in text and '"choice": "b"' not in text
        assert '"choice":"b"' not in text


async def test_bad_token_404(hass, setup_integration, hass_client_no_auth):
    http = await hass_client_no_auth()
    r = await http.get("/api/limelight/keeper/not-a-token")
    assert r.status == 404
    r = await http.post("/api/limelight/keeper/not-a-token", data={"choice": "a"})
    assert r.status == 404


async def test_new_link_invalidates_old(hass, setup_integration, hass_ws_client, hass_client_no_auth):
    ws = await hass_ws_client(hass)
    http = await hass_client_no_auth()
    await _save(ws)
    first = (await _ws(ws, 1, {"type": "limelight/keeper/create", "show_id": "s1"}))["result"]["path"]
    second = (await _ws(ws, 2, {"type": "limelight/keeper/create", "show_id": "s1"}))["result"]["path"]
    assert first != second
    assert (await http.get(first)).status == 404
    assert (await http.get(second)).status == 200
    assert (await http.post(first, data={"choice": "a"})).status == 404
    assert hass.data[DOMAIN]["storage"].get_choice("s1") is None


async def test_invalid_choice_does_not_consume_token(hass, setup_integration, hass_ws_client, hass_client_no_auth):
    ws = await hass_ws_client(hass)
    http = await hass_client_no_auth()
    await _save(ws)
    path = (await _ws(ws, 1, {"type": "limelight/keeper/create", "show_id": "s1"}))["result"]["path"]
    assert (await http.post(path, data={"choice": "c"})).status == 400
    assert (await http.get(path)).status == 200


async def test_names_are_escaped(hass, setup_integration, hass_ws_client, hass_client_no_auth):
    ws = await hass_ws_client(hass)
    http = await hass_client_no_auth()
    evil = "<script>alert(1)</script>"
    await _save(ws, name=evil, reveal={"a": {"name": evil, "color": "red;}</style>"},
                                         "b": {"name": 'x" onclick="y', "color": "#112233"}})
    path = (await _ws(ws, 1, {"type": "limelight/keeper/create", "show_id": "s1"}))["result"]["path"]
    text = await (await http.get(path)).text()
    assert evil not in text
    assert "&lt;script&gt;" in text
    assert 'onclick="y' not in text
    assert "red;}</style>" not in text


async def test_set_and_clear_over_websocket(hass, setup_integration, hass_ws_client):
    ws = await hass_ws_client(hass)
    await _save(ws)
    r = await _ws(ws, 1, {"type": "limelight/keeper/set", "show_id": "s1", "choice": "a"})
    assert r["success"] and r["result"] == {}
    st = await _ws(ws, 2, {"type": "limelight/keeper/status", "show_id": "s1"})
    assert st["result"]["sealed"] is True
    await _ws(ws, 3, {"type": "limelight/keeper/clear", "show_id": "s1"})
    st = await _ws(ws, 4, {"type": "limelight/keeper/status", "show_id": "s1"})
    assert st["result"]["sealed"] is False
    r = await _ws(ws, 5, {"type": "limelight/keeper/set", "show_id": "s1", "choice": "z"})
    assert not r["success"]


async def test_create_for_unknown_show(hass, setup_integration, hass_ws_client):
    ws = await hass_ws_client(hass)
    r = await _ws(ws, 1, {"type": "limelight/keeper/create", "show_id": "nope"})
    assert not r["success"]
