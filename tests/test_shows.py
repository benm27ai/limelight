"""Show storage over WebSocket."""

from custom_components.limelight.const import DOMAIN

from .conftest import make_compiled, make_show


async def _call(client, _id, payload):
    client._next_id = getattr(client, "_next_id", 0) + 1
    await client.send_json({"id": client._next_id, **payload})
    return await client.receive_json()


async def test_save_bumps_rev_list_get_delete(hass, setup_integration, hass_ws_client):
    client = await hass_ws_client(hass)
    r = await _call(client, 1, {"type": "limelight/shows/save", "show": make_show(rev=99), "compiled": make_compiled()})
    assert r["success"] and r["result"] == {"rev": 1}
    r = await _call(client, 2, {"type": "limelight/shows/save", "show": make_show(name="Renamed"), "compiled": make_compiled(), "base_rev": 1})
    assert r["result"] == {"rev": 2}

    r = await _call(client, 3, {"type": "limelight/shows/list"})
    assert len(r["result"]) == 1
    item = r["result"][0]
    assert item["id"] == "s1" and item["name"] == "Renamed" and item["rev"] == 2 and item["updatedAt"]

    r = await _call(client, 4, {"type": "limelight/shows/get", "show_id": "s1"})
    assert r["result"]["name"] == "Renamed" and r["result"]["rev"] == 2

    r = await _call(client, 5, {"type": "limelight/shows/get", "show_id": "missing"})
    assert not r["success"] and r["error"]["code"] == "not_found"

    r = await _call(client, 6, {"type": "limelight/shows/delete", "show_id": "s1"})
    assert r["success"] and r["result"] == {}
    r = await _call(client, 7, {"type": "limelight/shows/list"})
    assert r["result"] == []


async def test_save_requires_id(hass, setup_integration, hass_ws_client):
    client = await hass_ws_client(hass)
    r = await _call(client, 1, {"type": "limelight/shows/save", "show": {"name": "x"}, "compiled": {}})
    assert not r["success"]


async def test_storage_persists_across_reload(hass, setup_integration, hass_ws_client, hass_storage):
    client = await hass_ws_client(hass)
    await _call(client, 1, {"type": "limelight/shows/save", "show": make_show(), "compiled": make_compiled()})
    await hass.async_block_till_done()
    assert "limelight.shows" in hass_storage
    entry = setup_integration
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert hass.data[DOMAIN]["storage"].get_show("s1")["name"] == "Test show"
    assert hass.data[DOMAIN]["storage"].get_compiled("s1")["rev"] == 1


async def test_sealed_store_is_private(hass, setup_integration):
    assert hass.data[DOMAIN]["storage"]._sealed_store._private is True


async def test_save_with_null_compiled_keeps_previous(hass, setup_integration, hass_ws_client):
    client = await hass_ws_client(hass)
    await _call(client, 1, {"type": "limelight/shows/save", "show": make_show(), "compiled": make_compiled()})
    r = await _call(client, 2, {"type": "limelight/shows/save", "show": make_show(name="B"), "compiled": None, "base_rev": 1})
    assert r["success"] and r["result"] == {"rev": 2}
    assert hass.data[DOMAIN]["storage"].get_compiled("s1")["speaker"] == "media_player.sonos"


async def test_save_from_a_window_with_an_older_copy_is_refused(hass, setup_integration, hass_ws_client):
    """Two windows: the one that saved last must not silently wipe the other's newer work."""
    client = await hass_ws_client(hass)
    save = {"type": "limelight/shows/save", "compiled": make_compiled()}
    r = await _call(client, 1, {**save, "show": make_show(name="A")})
    assert r["result"] == {"rev": 1}
    # window 1 saves twice
    r = await _call(client, 2, {**save, "show": make_show(name="A2"), "base_rev": 1})
    assert r["result"] == {"rev": 2}
    # window 2 still has rev 1
    r = await _call(client, 3, {**save, "show": make_show(name="Old"), "base_rev": 1})
    assert not r["success"] and r["error"]["code"] == "conflict"
    # a page from an older Limelight sends no rev at all
    r = await _call(client, 4, {**save, "show": make_show(name="Older build")})
    assert not r["success"] and r["error"]["code"] == "outdated_editor"
    assert hass.data[DOMAIN]["storage"].get_show("s1")["name"] == "A2"
    assert hass.data[DOMAIN]["storage"].rev_of("s1") == 2
    assert hass.data[DOMAIN]["storage"].rev_of("missing") is None


async def test_a_brand_new_show_needs_no_rev(hass, setup_integration, hass_ws_client):
    client = await hass_ws_client(hass)
    r = await _call(client, 1, {"type": "limelight/shows/save", "show": make_show("s9"), "compiled": None, "base_rev": 0})
    assert r["success"] and r["result"] == {"rev": 1}
