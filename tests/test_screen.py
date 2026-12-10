"""The TV: the limelight.screen service, looping, and the intro video before the show."""

from __future__ import annotations

import asyncio
from pathlib import Path

import pytest

from custom_components.limelight import engine as engine_mod
from custom_components.limelight import screen as screen_mod
from custom_components.limelight.const import AUDIO_DIR, DOMAIN
from custom_components.limelight.engine import Engine
from homeassistant.exceptions import HomeAssistantError

from .test_engine import Rig, _make, fast, on, save, seg, wait_state  # noqa: F401

TV = "media_player.tv_cast"
KEY = "v" * 32 + ".mp4"
BASE = "http://192.168.1.50:8123"


class TvRig(Rig):
    """The speaker rig plus a fake Chromecast TV that plays each video for a set time."""

    def __init__(self, hass):
        super().__init__(hass)
        self.tv_len = {}  # url fragment -> seconds it plays
        self.tv_never_plays = False
        hass.states.async_set(TV, "off")
        hass.services.async_register("media_player", "turn_off", self._turn_off)

    async def _play_media(self, call):
        ids = call.data["entity_id"]
        if TV in (ids if isinstance(ids, list) else [ids]):
            url = call.data["media_content_id"]
            self.hass.states.async_set(TV, "idle", {"media_content_id": url})
            if not self.tv_never_plays:
                length = next((v for k, v in self.tv_len.items() if k in url), 5.0)
                self.hass.async_create_background_task(self._tv_run(url, length), "fake tv")
            return
        await super()._play_media(call)

    async def _tv_run(self, url, length):
        await asyncio.sleep(0.02)
        self.hass.states.async_set(TV, "buffering", {"media_content_id": url})
        self.hass.states.async_set(TV, "playing", {"media_content_id": url})
        await asyncio.sleep(length)
        if self.hass.states.get(TV).attributes.get("media_content_id") == url:
            self.hass.states.async_set(TV, "idle", {"media_content_id": url})

    async def _turn_off(self, call):
        self.hass.states.async_set(TV, "off")

    def tv_plays(self):
        return [d["media_content_id"] for d in self.calls("media_player", "play_media") if d["entity_id"] == TV]


@pytest.fixture
async def tv(hass, setup_integration, fast, monkeypatch):
    monkeypatch.setattr(screen_mod, "QUICK_END", 0.05)  # fake videos are short
    hass.config.internal_url = BASE
    folder = Path(hass.config.path(AUDIO_DIR))
    folder.mkdir(parents=True, exist_ok=True)
    (folder / KEY).write_bytes(b"not really a video")
    rig = TvRig(hass)
    storage = hass.data[DOMAIN]["storage"]
    rig.engine = Engine(hass, storage, source_factory=lambda h, e: _make(rig))
    rig.storage = storage
    hass.data[DOMAIN]["engine"] = rig.engine  # so the service drives this engine's TV
    yield rig
    await rig.engine.async_shutdown()
    (folder / KEY).unlink(missing_ok=True)


async def _screen(hass, video, loop=True):
    await hass.services.async_call(DOMAIN, "screen", {"entity_id": TV, "video": video, "loop": loop}, blocking=True)


async def test_service_plays_a_stored_video_on_the_tv(hass, tv):
    await _screen(hass, KEY)
    (play,) = tv.calls("media_player", "play_media")
    assert play["entity_id"] == TV
    assert play["media_content_id"] == f"{BASE}/api/limelight/audio/{KEY}"
    assert play["media_content_type"] == "video/mp4"


async def test_black_is_built_in_and_off_closes_the_player(hass, tv):
    await _screen(hass, "black")
    assert tv.tv_plays() == [f"{BASE}/api/limelight/loop/black.m3u8"]  # a repeating playlist
    (play,) = tv.calls("media_player", "play_media")
    assert play["media_content_type"] == "application/x-mpegURL"
    await _screen(hass, "off")
    assert tv.calls("media_player", "turn_off") == [{"entity_id": TV}]


async def test_unknown_or_missing_videos_are_refused(hass, tv):
    with pytest.raises(HomeAssistantError, match="does not have that video"):
        await _screen(hass, "../../secrets.yaml")
    with pytest.raises(HomeAssistantError, match="Screen tab"):
        await _screen(hass, "w" * 32 + ".mp4")


async def test_a_looped_video_is_played_again_when_it_ends(hass, tv):
    tv.tv_len = {KEY: 0.1}
    await _screen(hass, KEY)
    await asyncio.sleep(0.45)
    assert len(tv.tv_plays()) >= 3
    item = tv.engine.tv.current
    assert item is not None and not item.ended.is_set()


async def test_a_video_played_once_ends(hass, tv):
    tv.tv_len = {KEY: 0.1}
    await _screen(hass, KEY, loop=False)
    item = tv.engine.tv.current
    assert await screen_mod.async_wait(item.ended, 1.0)
    assert len(tv.tv_plays()) == 1


async def test_a_video_that_keeps_failing_is_not_looped_forever(hass, tv):
    tv.tv_len = {KEY: 0.01}
    await _screen(hass, KEY)
    await asyncio.sleep(0.5)
    assert len(tv.tv_plays()) == screen_mod.MAX_QUICK_ENDS
    assert tv.engine.tv.current.ended.is_set()


async def test_closing_the_cast_player_on_the_tv_ends_the_video(hass, tv):
    await _screen(hass, KEY)
    await asyncio.sleep(0.05)
    hass.states.async_set(TV, "off")
    await hass.async_block_till_done()
    assert tv.engine.tv.current is None


def _screen_cfg(intro=True, dark=True, secs=0.2):
    return {"player": TV, "intro": f"limelight-file:{KEY}" if intro else None, "introSecs": secs, "dark": dark}


async def test_intro_plays_before_the_song_then_the_tv_goes_dark(hass, tv):
    tv.tv_len = {KEY: 0.2}
    await save(tv, [seg(dur=0.3, cues=[on(0.1, brightness=4)])], screen=_screen_cfg())
    states = []
    tv.engine.subscribe(lambda s: states.append(s["state"]))
    await tv.engine.async_start("s1", rehearsal=True)
    await wait_state(tv.engine, "finished")
    order = [d["media_content_id"] for d in tv.calls("media_player", "play_media")]
    assert order[0].endswith(KEY)  # the intro first, on the TV
    assert order[1].endswith("black.m3u8")  # then the TV goes dark
    assert order[2] == "spotify:track:t0"  # and the song starts on the speaker
    assert "intro" in states and states.index("intro") < states.index("running")


async def test_the_song_waits_for_the_intro_to_end(hass, tv):
    tv.tv_len = {KEY: 0.4}
    await save(tv, [seg(dur=0.2)], screen=_screen_cfg(dark=False, secs=0.4))
    await tv.engine.async_start("s1", rehearsal=True)
    await wait_state(tv.engine, "finished")
    times = {svc + d.get("media_content_id", ""): t for t, dom, svc, d in tv.timeline if dom == "media_player"}
    intro_at = times["play_media" + f"{BASE}/api/limelight/audio/{KEY}"]
    song_at = times["play_mediaspotify:track:t0"]
    assert song_at - intro_at >= 0.4
    assert not any("black" in p for p in tv.tv_plays())  # dark is off


async def test_starting_later_skips_the_intro(hass, tv):
    await save(tv, [seg(dur=1.0)], screen=_screen_cfg())
    await tv.engine.async_start("s1", rehearsal=True, from_t=0.5)
    await wait_state(tv.engine, "finished")
    assert not any(p.endswith(KEY) for p in tv.tv_plays())
    assert any(p.endswith("black.m3u8") for p in tv.tv_plays())


async def test_a_tv_that_never_starts_the_intro_does_not_hold_up_the_show(hass, tv, monkeypatch):
    monkeypatch.setattr(engine_mod, "INTRO_START_TIMEOUT", 0.2)
    tv.tv_never_plays = True
    await save(tv, [seg(dur=0.2)], screen=_screen_cfg(dark=False))
    await tv.engine.async_start("s1", rehearsal=True)
    await wait_state(tv.engine, "finished")
    assert "did not start the intro" in tv.engine.status()["message"]
    assert tv.calls("media_player", "turn_off") == [{"entity_id": TV}]


async def test_stopping_during_the_intro_closes_it_on_the_tv(hass, tv):
    tv.tv_len = {KEY: 5.0}
    await save(tv, [seg(dur=0.2)], screen=_screen_cfg(secs=5.0))
    await tv.engine.async_start("s1", rehearsal=True)
    await wait_state(tv.engine, "intro")
    await asyncio.sleep(0.1)
    await tv.engine.async_stop()
    assert tv.engine.state == "idle"
    assert tv.calls("media_player", "turn_off") == [{"entity_id": TV}]
    assert not [d for d in tv.calls("media_player", "play_media") if d["entity_id"] != TV]  # song never started


async def test_a_reveal_marker_can_play_the_answer_video(hass, tv):
    pick = lambda video: {"service": "limelight.screen", "entity_ids": [TV], "data": {"video": video}}  # noqa: E731
    cue = {"t": 0.05, "service": "", "entity_ids": [], "data": {}, "marker": True,
           "reveal": {"kind": "pick", "a": pick(KEY), "b": pick("black"), "rehearsal": None}}
    await save(tv, [seg(dur=0.3, cues=[cue])])
    await tv.storage.async_set_choice("s1", "a")
    await tv.engine.async_start("s1")
    await wait_state(tv.engine, "finished")
    await hass.async_block_till_done()
    assert tv.tv_plays() == [f"{BASE}/api/limelight/audio/{KEY}"]
