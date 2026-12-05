"""Song files stored on Home Assistant for the speaker to play."""

import pytest

from custom_components.limelight import engine as engine_mod
from custom_components.limelight.audio import valid_key

from .test_engine import Rig, _make, fast, on, save, seg, wait_state  # noqa: F401
from custom_components.limelight.const import DOMAIN
from custom_components.limelight.engine import Engine

BODY = bytes(range(256)) * 40  # 10,240 bytes


@pytest.fixture(autouse=True)
def audio_folder(tmp_path, monkeypatch):
    """Keep uploaded files out of the shared test config folder."""
    folder = tmp_path / "limelight_audio"
    monkeypatch.setattr("custom_components.limelight.audio.audio_dir", lambda hass: folder)
    return folder


async def _ws(client, payload):
    client._next_id = getattr(client, "_next_id", 0) + 1
    await client.send_json({"id": client._next_id, **payload})
    return await client.receive_json()


async def _upload(http, name="song.mp3", body=BODY, **params):
    return await http.post("/api/limelight/audio", params={"name": name, **params}, data=body)


async def test_upload_needs_login(hass, setup_integration, hass_client_no_auth, audio_folder):
    http = await hass_client_no_auth()
    r = await _upload(http)
    assert r.status == 401
    assert not audio_folder.exists()


async def test_upload_then_speaker_fetch_with_ranges(hass, setup_integration, hass_client, hass_client_no_auth, audio_folder):
    http = await hass_client()
    r = await _upload(http, name="All I Want.MP3")
    assert r.status == 200
    data = await r.json()
    key = data["key"]
    assert valid_key(key) and key.endswith(".mp3") and data["size"] == len(BODY)
    assert (audio_folder / key).read_bytes() == BODY

    speaker = await hass_client_no_auth()  # a speaker cannot log in
    got = await speaker.get(f"/api/limelight/audio/{key}")
    assert got.status == 200
    assert got.headers["Content-Type"] == "audio/mpeg"
    assert await got.read() == BODY
    # seeking: the speaker asks for a byte range
    part = await speaker.get(f"/api/limelight/audio/{key}", headers={"Range": "bytes=100-199"})
    assert part.status == 206
    assert await part.read() == BODY[100:200]
    head = await speaker.head(f"/api/limelight/audio/{key}")
    assert head.status == 200 and int(head.headers["Content-Length"]) == len(BODY)


async def test_replace_removes_the_old_file(hass, setup_integration, hass_client, audio_folder):
    http = await hass_client()
    first = (await (await _upload(http)).json())["key"]
    second = (await (await _upload(http, name="b.m4a", replace=first)).json())["key"]
    names = sorted(p.name for p in audio_folder.iterdir())
    assert names == [second] and second.endswith(".m4a")


@pytest.mark.parametrize("name", ["notes.txt", "evil.mp3.exe", "", "noext"])
async def test_upload_rejects_other_file_types(hass, setup_integration, hass_client, name):
    http = await hass_client()
    r = await _upload(http, name=name)
    assert r.status == 400


async def test_empty_upload_is_rejected(hass, setup_integration, hass_client, audio_folder):
    http = await hass_client()
    r = await _upload(http, body=b"")
    assert r.status == 400
    assert not list(audio_folder.iterdir())


@pytest.mark.parametrize("key", ["..%2F..%2Fsecrets.yaml", "short.mp3", "a" * 30 + ".txt", "a" * 30 + ".mp3"])
async def test_fetch_unknown_or_bad_key_is_refused(hass, setup_integration, hass_client_no_auth, key):
    http = await hass_client_no_auth()
    r = await http.get(f"/api/limelight/audio/{key}")
    assert r.status in (400, 404)  # Home Assistant itself blocks path tricks with 400


async def test_ws_url_and_engine_play_the_file(hass, setup_integration, hass_client, hass_ws_client, fast):
    hass.config.internal_url = "http://192.168.1.50:8123"
    http = await hass_client()
    key = (await (await _upload(http)).json())["key"]
    ws = await hass_ws_client(hass)
    r = await _ws(ws, {"type": "limelight/audio/url", "key": key})
    url = r["result"]["url"]
    assert url == f"http://192.168.1.50:8123/api/limelight/audio/{key}"
    r = await _ws(ws, {"type": "limelight/audio/url", "key": "x" * 30 + ".mp3"})
    assert not r["success"]

    rig = Rig(hass)
    storage = hass.data[DOMAIN]["storage"]
    rig.engine = Engine(hass, storage, source_factory=lambda h, e: _make(rig))
    rig.storage = storage
    song = seg(0, 0.0, 0.3, cues=[on(0.1, brightness=9)])
    song["uri"] = f"limelight-file:{key}"
    await save(rig, [song])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    (play,) = rig.calls("media_player", "play_media")
    assert play["media_content_id"] == url and play["media_content_type"] == "music"


async def test_engine_reports_a_missing_file(hass, setup_integration, fast):
    hass.config.internal_url = "http://192.168.1.50:8123"
    rig = Rig(hass)
    storage = hass.data[DOMAIN]["storage"]
    rig.engine = Engine(hass, storage, source_factory=lambda h, e: _make(rig))
    rig.storage = storage
    song = seg(0, 0.0, 0.3)
    song["uri"] = "limelight-file:" + "z" * 32 + ".mp3"
    await save(rig, [song])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "error")
    assert "My file" in rig.engine.status()["message"]
    assert rig.calls("media_player", "play_media") == []
