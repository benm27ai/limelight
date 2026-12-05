"""Earlier versions of shows, and bringing back deleted shows."""

from __future__ import annotations

from datetime import timedelta

from pytest_homeassistant_custom_component.common import async_fire_time_changed

from custom_components.limelight import history as history_mod
from custom_components.limelight.const import DOMAIN

from .conftest import make_compiled, make_show

PHOTO = "data:image/jpeg;base64," + "A" * 5000


def _storage(hass):
    return hass.data[DOMAIN]["storage"]


async def _save(hass, freezer, after_s, keep=False, **over):
    freezer.tick(timedelta(seconds=after_s))
    return await _storage(hass).async_save_show(make_show(**over), make_compiled(), keep)


async def test_one_version_kept_per_five_minutes(hass, setup_integration, freezer):
    st = _storage(hass)
    await _save(hass, freezer, 0, name="v1")          # rev 1, nothing replaced yet
    await _save(hass, freezer, 1, name="v2")          # keeps v1
    await _save(hass, freezer, 120, name="v3")        # v2 is 1 s after v1: not kept
    await _save(hass, freezer, 300, name="v4")        # v3 is 2 min after v1: not kept
    await _save(hass, freezer, 60, name="v5")         # v4 is 7 min after v1: kept
    assert [(v["rev"], v["name"]) for v in st.history.versions("s1")] == [(4, "v4"), (1, "v1")]
    assert st.history.get("s1", 4)["name"] == "v4"
    assert st.history.get("s1", 2) is None


async def test_keep_version_always_keeps_the_one_replaced(hass, setup_integration, freezer):
    st = _storage(hass)
    await _save(hass, freezer, 0, name="a")
    await _save(hass, freezer, 1, name="b")
    await _save(hass, freezer, 1, keep=True, name="restored")
    assert [v["name"] for v in st.history.versions("s1")] == ["b", "a"]


async def test_oldest_versions_are_dropped(hass, setup_integration, freezer, monkeypatch):
    monkeypatch.setattr(history_mod, "MAX_VERSIONS", 3)
    for i in range(6):
        await _save(hass, freezer, 400, name=f"v{i}")
    assert [v["name"] for v in _storage(hass).history.versions("s1")] == ["v4", "v3", "v2"]


async def test_versions_share_one_copy_of_the_stage_photo(hass, setup_integration, freezer):
    st = _storage(hass)
    for i in range(3):
        await _save(hass, freezer, 400, name=f"v{i}", stage={"photo": PHOTO})
    assert len(st.history._photos) == 1
    rev = st.history.versions("s1")[0]["rev"]
    assert st.history.get("s1", rev)["stage"]["photo"] == PHOTO
    stored = st.history._shows["s1"]["versions"][0]["show"]["stage"]["photo"]
    assert stored.startswith(history_mod.PHOTO_REF)


async def test_summary_counts(hass, setup_integration, freezer):
    show = {"segments": [{}, {}], "fixtures": [{}], "tracks": [{"clips": [{}, {}]}, {"clips": [{}]}], "markers": [{}]}
    assert history_mod.summary(show) == {"songs": 2, "lights": 1, "clips": 3, "markers": 1}


async def test_deleted_show_can_be_brought_back_with_its_seal(hass, setup_integration, freezer):
    st = _storage(hass)
    await _save(hass, freezer, 0, name="Reveal")
    await st.async_set_choice("s1", "b")
    await st.async_delete_show("s1")
    assert st.get_show("s1") is None
    deleted = st.history.deleted()
    assert [(d["id"], d["name"], d["versions"]) for d in deleted] == [("s1", "Reveal", 1)]
    doc = st.history.get("s1", st.history.versions("s1")[0]["rev"])
    await st.async_save_show(doc, None)
    assert st.get_show("s1")["name"] == "Reveal"
    assert st.history.deleted() == []
    assert st.keeper_status("s1")["sealed"] is True
    assert st.get_choice("s1") == "b"


async def test_deleted_shows_are_forgotten_after_30_days(hass, setup_integration, hass_storage, freezer):
    st = _storage(hass)
    await _save(hass, freezer, 0)
    await st.async_set_choice("s1", "a")
    await st.async_delete_show("s1")
    await st.history.async_flush()
    freezer.tick(timedelta(days=31))
    entry = setup_integration
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    st = _storage(hass)
    assert st.history.deleted() == []
    assert st.get_choice("s1") is None


async def test_history_survives_a_reload(hass, setup_integration, freezer):
    await _save(hass, freezer, 0, name="first")
    await _save(hass, freezer, 1, name="second")
    entry = setup_integration
    assert await hass.config_entries.async_reload(entry.entry_id)
    await hass.async_block_till_done()
    assert [v["name"] for v in _storage(hass).history.versions("s1")] == ["first"]


async def test_history_is_written_after_a_short_delay(hass, setup_integration, hass_storage, freezer):
    await _save(hass, freezer, 0)
    await _save(hass, freezer, 1)
    freezer.tick(timedelta(seconds=history_mod.SAVE_DELAY + 1))
    async_fire_time_changed(hass)
    await hass.async_block_till_done()
    data = hass_storage["limelight.history"]["data"]
    assert data["shows"]["s1"]["versions"][0]["rev"] == 1
    assert "answers" not in data and "choice" not in str(data)


async def _ws(client, payload):
    client._next_id = getattr(client, "_next_id", 0) + 1
    await client.send_json({"id": client._next_id, **payload})
    return await client.receive_json()


async def test_history_websocket_commands(hass, setup_integration, hass_ws_client, freezer):
    client = await hass_ws_client(hass)
    save = {"type": "limelight/shows/save", "compiled": make_compiled()}
    await _ws(client, {**save, "show": make_show(name="one")})
    freezer.tick(timedelta(seconds=1))
    r = await _ws(client, {**save, "show": make_show(name="two"), "base_rev": 1, "keep_version": True})
    assert r["result"] == {"rev": 2}

    r = await _ws(client, {"type": "limelight/history/list", "show_id": "s1"})
    assert [(v["rev"], v["name"], v["clips"]) for v in r["result"]] == [(1, "one", 0)]
    r = await _ws(client, {"type": "limelight/history/get", "show_id": "s1", "rev": 1})
    assert r["success"] and r["result"]["name"] == "one"
    r = await _ws(client, {"type": "limelight/history/get", "show_id": "s1", "rev": 9})
    assert not r["success"] and r["error"]["code"] == "not_found"

    r = await _ws(client, {"type": "limelight/history/deleted"})
    assert r["result"] == []
    await _ws(client, {"type": "limelight/shows/delete", "show_id": "s1"})
    r = await _ws(client, {"type": "limelight/history/deleted"})
    assert [d["id"] for d in r["result"]] == ["s1"]
