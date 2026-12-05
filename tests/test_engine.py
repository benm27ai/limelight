"""Engine tests: short real-time shows against mocked services and a fake speaker."""

from __future__ import annotations

import asyncio
import logging

import pytest
from pytest_homeassistant_custom_component.common import async_mock_service

from custom_components.limelight import engine as engine_mod
from custom_components.limelight.const import DOMAIN
from custom_components.limelight.engine import Engine, EngineError
from homeassistant.const import EVENT_CALL_SERVICE
from homeassistant.core import callback

from .conftest import make_compiled, make_show

SPEAKER = "media_player.sonos"


class FakeSource:
    """Reports the exact song position from the fake speaker (fine resolution)."""

    resolution = 0.01

    def __init__(self, rig):
        self.rig = rig

    async def sample(self):
        if self.rig.s0 is None:
            return None
        now = self.rig.hass.loop.time()
        return (now, now, now - self.rig.s0)


class WholeSecondSource(FakeSource):
    """Like Sonos: whole seconds only."""

    resolution = 1.0

    async def sample(self):
        if self.rig.s0 is None:
            return None
        before = self.rig.hass.loop.time()
        after = before + 0.002
        return (before, after, float(int(after - self.rig.s0)))


class Rig:
    """Fake speaker plus mocked light services and a unified call timeline."""

    def __init__(self, hass):
        self.hass = hass
        self.s0 = None  # monotonic time at which the song position was 0
        self.speaker = SPEAKER
        self.never_plays = False
        self.stuck_plays = 0  # this many play_media calls load the song but stay paused
        self.play_delay = 0.0
        self.silent_play = False
        self.pause_hangs = False  # media_pause never finishes, like an unreachable speaker
        self.source_cls = FakeSource
        self.duration = None
        self.timeline = []  # (loop time, domain, service, data)
        self.light_on = async_mock_service(hass, "light", "turn_on")
        self.light_off = async_mock_service(hass, "light", "turn_off")
        self.switch_on = async_mock_service(hass, "switch", "turn_on")
        self.switch_off = async_mock_service(hass, "switch", "turn_off")
        self.scene_create = async_mock_service(hass, "scene", "create")
        self.scene_on = async_mock_service(hass, "scene", "turn_on")
        hass.states.async_set(self.speaker, "idle")
        hass.bus.async_listen(EVENT_CALL_SERVICE, self._record)
        for name in ("play_media", "media_play", "media_seek", "media_pause", "volume_set", "volume_mute"):
            hass.services.async_register("media_player", name, getattr(self, f"_{name}"))

    @callback
    def _record(self, event):
        d = event.data
        self.timeline.append((self.hass.loop.time(), d["domain"], d["service"], dict(d["service_data"])))

    def calls(self, domain, service):
        return [d for _, dom, svc, d in self.timeline if dom == domain and svc == service]

    def names(self):
        return [f"{dom}.{svc}" for _, dom, svc, _ in self.timeline]

    async def _play_media(self, call):
        if self.never_plays:
            return
        self._content = call.data["media_content_id"]
        if self.stuck_plays > 0:
            self.stuck_plays -= 1
            self.hass.states.async_set(self.speaker, "paused", {"media_content_id": self._content})
            return
        if self.play_delay:
            await asyncio.sleep(self.play_delay)
        self.s0 = self.hass.loop.time()
        if self.silent_play:
            return  # reports nothing new, like some players
        attrs = {"media_content_id": call.data["media_content_id"]}
        if self.duration:
            attrs["media_duration"] = self.duration
        self.hass.states.async_set(self.speaker, "playing", attrs)

    async def _media_play(self, call):
        if self.never_plays or self.hass.states.get(self.speaker).state == "playing":
            return
        self.s0 = self.hass.loop.time()
        self.hass.states.async_set(self.speaker, "playing", {"media_content_id": getattr(self, "_content", "x")})

    async def _media_seek(self, call):
        self.s0 = self.hass.loop.time() - float(call.data["seek_position"])

    async def _media_pause(self, call):
        if self.pause_hangs:
            await asyncio.sleep(30)
        self.hass.states.async_set(self.speaker, "paused")

    async def _volume_set(self, call):
        pass

    async def _volume_mute(self, call):
        pass

    def timeline_since_play(self, domain, service):
        """(seconds since the song started, data) for each call of a service."""
        return [(t - self.s0, d) for t, dom, svc, d in self.timeline if dom == domain and svc == service]


@pytest.fixture
def fast(monkeypatch):
    monkeypatch.setattr(engine_mod, "SPEAKER_TIMEOUT", 0.4)
    monkeypatch.setattr(engine_mod, "SEEK_TIMEOUT", 0.5)
    monkeypatch.setattr(engine_mod, "SEEK_POLL", 0.01)
    monkeypatch.setattr(engine_mod, "FRESH_FALLBACK", 0.3)
    monkeypatch.setattr(engine_mod, "FAST_POLL", 0.01)
    monkeypatch.setattr(engine_mod, "FAST_WINDOW", 5.0)
    monkeypatch.setattr(engine_mod, "SLOW_POLL", 0.05)
    monkeypatch.setattr(engine_mod, "SCHED_STEP", 0.02)
    monkeypatch.setattr(engine_mod, "RESEND_INTERVAL", 0.1)
    monkeypatch.setattr(engine_mod, "RESEND_DURATION", 0.5)
    monkeypatch.setattr(engine_mod, "STATUS_INTERVAL", 0.1)


@pytest.fixture
async def rig(hass, setup_integration, fast):
    rig = Rig(hass)
    storage = hass.data[DOMAIN]["storage"]
    engine = Engine(hass, storage, source_factory=lambda h, e: _make(rig))
    rig.engine = engine
    rig.storage = storage
    yield rig
    await engine.async_shutdown()


async def _make(rig):
    return rig.source_cls(rig)


def seg(idx=0, show_start=0.0, dur=1.0, in_=0.0, cues=(), gap="blackout"):
    return {
        "id": f"seg{idx}",
        "uri": f"spotify:track:t{idx}",
        "in": in_,
        "out": in_ + dur,
        "showStart": show_start,
        "dur": dur,
        "gapLook": gap,
        "cues": list(cues),
    }


def on(t, ids=("light.tree",), **data):
    return {"t": t, "service": "light.turn_on", "entity_ids": list(ids), "data": data}


def off(t, ids=("light.tree",)):
    return {"t": t, "service": "light.turn_off", "entity_ids": list(ids), "data": {"transition": 0.3}}


async def save(rig, segments, show_id="s1", **over):
    duration = sum(s["dur"] for s in segments)
    compiled = make_compiled(show_id, segments=segments, duration=duration, **over)
    await rig.storage.async_save_show(make_show(show_id), compiled)


async def wait_state(engine, state, timeout=5.0):
    async def _wait():
        while engine.state != state:
            await asyncio.sleep(0.01)

    try:
        await asyncio.wait_for(_wait(), timeout)
    except TimeoutError:
        raise AssertionError(f"engine stuck in {engine.state}: {engine.status()['message']}") from None


async def test_cues_fire_in_order_with_data(hass, rig):
    await save(
        rig,
        [seg(cues=[
            on(0.05, rgb_color=[255, 0, 0], brightness=200, transition=0.1),
            {"t": 0.15, "service": "switch.turn_on", "entity_ids": ["switch.plug"], "data": {}},
            off(0.25),
        ])],
        lights=["light.tree", "switch.plug"],
        volume=0.3,
    )
    result = await rig.engine.async_start("s1")
    assert result == {"ok": True, "warning": "Nothing is sealed yet. The reveal will use the rehearsal color."}
    await wait_state(rig.engine, "finished")
    assert rig.names()[:3] == ["scene.create", "media_player.volume_set", "media_player.play_media"]
    assert rig.scene_create[0].data == {"scene_id": "limelight_before_show", "snapshot_entities": ["light.tree", "switch.plug"]}
    assert rig.calls("media_player", "volume_set")[0]["volume_level"] == 0.3
    play = rig.calls("media_player", "play_media")[0]
    assert play["media_content_id"] == "spotify:track:t0" and play["media_content_type"] == "music"
    assert rig.light_on[0].data == {"entity_id": ["light.tree"], "rgb_color": [255, 0, 0], "brightness": 200, "transition": 0.1}
    assert rig.switch_on[0].data == {"entity_id": ["switch.plug"]}
    assert rig.light_off[0].data == {"entity_id": ["light.tree"], "transition": 0.3}
    order = [n for n in rig.names() if n.startswith(("light.", "switch."))]
    assert order == ["light.turn_on", "switch.turn_on", "light.turn_off"]
    assert rig.engine.status()["t"] == pytest.approx(1.0)


async def test_cue_timing_with_music_offset_and_nudge(hass, rig):
    await save(rig, [seg(dur=1.0, cues=[on(0.2, brightness=10), on(0.5, brightness=20)])], musicOffsetMs=100)
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "running")
    assert rig.engine.nudge(100) == 100
    await wait_state(rig.engine, "finished")
    t1, t2 = (t for t, _ in rig.timeline_since_play("light", "turn_on"))
    # First cue was scheduled before... the nudge landed while it was pending or not,
    # so only require it is no earlier than the plain offset.
    assert t1 >= 0.2 + 0.1 - 0.03
    assert t2 == pytest.approx(0.5 + 0.1 + 0.1, abs=0.06)


async def test_cue_timing_exact(hass, rig):
    await save(rig, [seg(dur=0.8, cues=[on(0.3, brightness=10)])], musicOffsetMs=-100)
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    (t, _), = rig.timeline_since_play("light", "turn_on")
    assert t == pytest.approx(0.2, abs=0.05)


async def test_nudge_clamped(hass, rig):
    assert rig.engine.nudge(99999) == 5000
    assert rig.engine.nudge(-99999 * 2) == -5000


def reveal_cues(t=0.05):
    return [
        {"t": t, "service": "light.turn_on", "entity_ids": ["light.tree"],
         "data": {"brightness": 255, "transition": 0}, "reveal": {"kind": "rgb"}},
        {"t": t, "service": "switch.turn_on", "entity_ids": [],
         "data": {}, "reveal": {"kind": "pair", "a": "switch.pink", "b": "switch.blue"}},
    ]


@pytest.mark.parametrize("choice,color,on_plug,off_plug", [
    ("a", [255, 105, 180], "switch.pink", "switch.blue"),
    ("b", [30, 144, 255], "switch.blue", "switch.pink"),
])
async def test_reveal_substitutes_sealed_choice(hass, rig, choice, color, on_plug, off_plug):
    await save(rig, [seg(cues=reveal_cues())])
    await rig.storage.async_set_choice("s1", choice)
    result = await rig.engine.async_start("s1")
    assert "warning" not in result
    await wait_state(rig.engine, "finished")
    assert rig.light_on[0].data["rgb_color"] == color
    assert rig.light_on[0].data["brightness"] == 255
    assert rig.switch_on[0].data["entity_id"] == [on_plug]
    assert rig.switch_off[0].data["entity_id"] == [off_plug]
    # The status never says which color was sealed.
    msg = rig.engine.status()["message"]
    assert "pink" not in msg.lower() and "blue" not in msg.lower()


async def test_rehearsal_uses_rehearsal_color_even_when_sealed(hass, rig):
    await save(rig, [seg(cues=reveal_cues())])
    await rig.storage.async_set_choice("s1", "a")
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    assert rig.light_on[0].data["rgb_color"] == [255, 215, 0]
    assert {tuple(c.data["entity_id"]) for c in rig.switch_on} == {("switch.pink", "switch.blue")}
    assert rig.switch_off == []
    assert "ehearsal" in rig.engine.status()["message"]


async def test_nothing_sealed_uses_rehearsal_color(hass, rig):
    await save(rig, [seg(cues=reveal_cues())])
    result = await rig.engine.async_start("s1")
    assert "warning" in result
    await wait_state(rig.engine, "finished")
    assert rig.light_on[0].data["rgb_color"] == [255, 215, 0]
    assert "sealed" in rig.engine.status()["message"].lower()


async def test_reveal_cues_are_resent(hass, rig):
    await save(rig, [seg(dur=0.3, cues=reveal_cues(0.05) + [on(0.2, brightness=5)])])
    await rig.storage.async_set_choice("s1", "b")
    await rig.engine.async_start("s1")
    await wait_state(rig.engine, "finished")
    await asyncio.sleep(0.9)  # RESEND_DURATION 0.5 s at 0.1 s intervals
    reveals = [c for c in rig.light_on if "rgb_color" in c.data]
    assert len(reveals) == 1 + 5
    assert all(c.data["rgb_color"] == [30, 144, 255] for c in reveals)
    assert len(rig.switch_on) == 6
    # The ordinary cue is not resent.
    assert len([c for c in rig.light_on if "rgb_color" not in c.data]) == 1
    await asyncio.sleep(0.4)
    assert len([c for c in rig.light_on if "rgb_color" in c.data]) == 6


async def test_resend_only_covers_reveals_already_fired(hass, rig):
    late = {"t": 0.35, "service": "light.turn_on", "entity_ids": ["light.late"],
            "data": {}, "reveal": {"kind": "rgb"}}
    await save(rig, [seg(dur=0.4, cues=[reveal_cues(0.05)[0], late])])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    times = [t for t, _ in rig.timeline_since_play("light", "turn_on")]
    late_times = [t for t, d in rig.timeline_since_play("light", "turn_on") if d["entity_id"] == ["light.late"]]
    assert late_times and min(late_times) >= 0.3
    assert len(times) >= 3  # first reveal plus resends before the late one


async def test_two_segments_with_blackout_gap(hass, rig):
    segs = [
        seg(0, 0.0, 0.4, cues=[on(0.1, brightness=1)]),
        seg(1, 0.4, 0.4, in_=0.0, cues=[on(0.1, brightness=2)], gap="blackout"),
    ]
    await save(rig, segs, lights=["light.tree", "switch.plug"])
    states = []
    rig.engine.subscribe(lambda s: states.append((s["state"], s["segment_index"])))
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    names = rig.names()
    assert names.count("media_player.play_media") == 2
    plays = rig.calls("media_player", "play_media")
    assert [p["media_content_id"] for p in plays] == ["spotify:track:t0", "spotify:track:t1"]
    gap = [d for d in rig.calls("light", "turn_off")]
    assert gap == [{"entity_id": ["light.tree"], "transition": 0}]
    assert rig.calls("switch", "turn_off") == [{"entity_id": ["switch.plug"]}]
    # order: cue 1, blackout, second play, cue 2
    seq = [n for n in names if n in ("light.turn_on", "light.turn_off", "media_player.play_media")]
    assert seq == ["media_player.play_media", "light.turn_on", "light.turn_off",
                   "media_player.play_media", "light.turn_on"]
    assert [d["brightness"] for d in rig.calls("light", "turn_on")] == [1, 2]
    assert ("jumping", 1) in states and ("running", 1) in states
    assert [s for s in states if s[0] == "starting"]
    assert states[-1][0] == "finished"


async def test_hold_gap_does_nothing(hass, rig):
    segs = [seg(0, 0.0, 0.2), seg(1, 0.2, 0.2, gap="hold")]
    await save(rig, segs)
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    assert rig.light_off == [] and rig.switch_off == []


async def test_mid_song_start_mutes_seeks_unmutes(hass, rig):
    await save(rig, [seg(0, 0.0, 0.4, in_=30.0, cues=[on(0.1, brightness=9)])])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    names = [n for n in rig.names() if n.startswith("media_player.")]
    assert names[:4] == ["media_player.volume_mute", "media_player.play_media",
                         "media_player.media_seek", "media_player.volume_mute"]
    mutes = rig.calls("media_player", "volume_mute")
    assert [m["is_volume_muted"] for m in mutes] == [True, False]
    assert rig.calls("media_player", "media_seek")[0]["seek_position"] == 30.0
    # cue time is measured from the in point
    (t, _), = rig.timeline_since_play("light", "turn_on")
    assert t == pytest.approx(30.1, abs=0.06)


async def test_from_t_starts_in_second_segment_with_catch_up(hass, rig):
    segs = [
        seg(0, 0.0, 1.0, cues=[on(0.1, brightness=1)]),
        seg(1, 1.0, 1.0, in_=10.0, cues=[
            on(0.1, ids=("light.a",), brightness=11),
            on(0.2, ids=("light.a",), brightness=12),
            on(0.3, ids=("light.b",), brightness=13),
            on(0.8, ids=("light.a",), brightness=14),
        ]),
    ]
    await save(rig, segs)
    await rig.engine.async_start("s1", rehearsal=True, from_t=1.5)
    await wait_state(rig.engine, "running")
    await asyncio.sleep(0.05)
    # Only segment 1 plays and seeks to in + 0.5.
    assert [p["media_content_id"] for p in rig.calls("media_player", "play_media")] == ["spotify:track:t1"]
    assert rig.calls("media_player", "media_seek")[0]["seek_position"] == pytest.approx(10.5)
    # Catch-up: latest earlier cue per entity (a -> 12, b -> 13), fired at once.
    early = [(c.data["entity_id"], c.data["brightness"]) for c in rig.light_on]
    assert early == [(["light.a"], 12), (["light.b"], 13)]
    await wait_state(rig.engine, "finished")
    assert [c.data["brightness"] for c in rig.light_on] == [12, 13, 14]
    assert rig.engine.status()["segment_index"] == 1


async def test_reveal_now_fires_all_reveals_and_keeps_music(hass, rig):
    segs = [seg(0, 0.0, 2.0, cues=reveal_cues(1.5) + [on(1.0, brightness=7)])]
    await save(rig, segs)
    await rig.storage.async_set_choice("s1", "a")
    await rig.engine.async_start("s1")
    await wait_state(rig.engine, "running")
    await asyncio.sleep(0.1)
    assert rig.light_on == []
    await rig.engine.async_reveal_now()
    assert rig.engine.state == "finished"
    assert rig.light_on[0].data["rgb_color"] == [255, 105, 180]
    assert rig.switch_on[0].data["entity_id"] == ["switch.pink"]
    assert "media_player.media_pause" not in rig.names()
    await asyncio.sleep(0.4)
    # The ordinary 1.0 s cue never fires because scheduling stopped.
    assert not [c for c in rig.light_on if c.data.get("brightness") == 7]
    # reveal_now when nothing runs is harmless
    await rig.engine.async_reveal_now()


async def test_stop_restores_snapshot_and_pauses(hass, rig):
    await save(rig, [seg(dur=2.0, cues=[on(0.05, brightness=1), on(1.0, brightness=2)])])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "running")
    await asyncio.sleep(0.15)
    await rig.engine.async_stop(house_lights=True)
    assert rig.engine.state == "idle"
    assert rig.calls("media_player", "media_pause") == [{"entity_id": SPEAKER}]
    assert rig.scene_on[0].data == {"entity_id": "scene.limelight_before_show", "transition": 1}
    await asyncio.sleep(1.1)
    assert [c.data["brightness"] for c in rig.light_on] == [1]


async def test_stop_without_house_lights(hass, rig):
    await save(rig, [seg(dur=2.0)])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "running")
    await rig.engine.async_stop(house_lights=False)
    assert rig.scene_on == []
    assert rig.engine.state == "idle"


async def test_error_when_speaker_never_plays(hass, rig):
    rig.never_plays = True
    await save(rig, [seg(cues=[on(0.1, brightness=1)])])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "error")
    assert "speaker" in rig.engine.status()["message"].lower()
    assert rig.light_on == []
    assert rig.scene_on[0].data["entity_id"] == "scene.limelight_before_show"


async def test_unexpected_exception_becomes_error_state(hass, rig):
    async def boom(h, e):
        raise RuntimeError("kaboom")

    rig.engine.source_factory = boom
    await save(rig, [seg()])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "error")
    assert "RuntimeError" in rig.engine.status()["message"]
    # the engine is usable again
    rig.engine.source_factory = lambda h, e: _make(rig)
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")


async def test_service_failure_does_not_kill_show(hass, rig):
    hass.services.async_remove("light", "turn_on")  # now ServiceNotFound
    await save(rig, [seg(cues=[on(0.05, brightness=1)])])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")


async def test_start_refuses_missing_or_empty(hass, rig):
    with pytest.raises(EngineError):
        await rig.engine.async_start("nope")
    await save(rig, [])
    with pytest.raises(EngineError):
        await rig.engine.async_start("s1")
    await save(rig, [seg()], speaker=None)
    with pytest.raises(EngineError):
        await rig.engine.async_start("s1")


async def test_restart_while_running_snapshots_once(hass, rig):
    await save(rig, [seg(dur=2.0)])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "running")
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "running")
    assert len(rig.scene_create) == 1
    assert len(rig.calls("media_player", "play_media")) == 2


async def test_finish_pauses_when_song_is_longer_than_out(hass, rig):
    rig.duration = 200
    await save(rig, [seg(dur=0.2)])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    assert len(rig.calls("media_player", "media_pause")) == 1


async def test_finish_does_not_pause_when_song_ends_at_out(hass, rig):
    rig.duration = 0.5
    await save(rig, [seg(dur=0.2)])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    assert rig.calls("media_player", "media_pause") == []


async def test_status_reports_lock_and_time_and_pushes(hass, rig):
    await save(rig, [seg(dur=1.0)])
    seen = []
    rig.engine.subscribe(seen.append)
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "running")
    await asyncio.sleep(0.35)
    status = rig.engine.status()
    assert status["state"] == "running" and status["show_id"] == "s1" and status["rehearsal"] is True
    assert status["lock"]["quality"] in ("coarse", "tight")
    assert 0.2 < status["t"] < 0.6
    assert status["ts"] > 1e9
    await wait_state(rig.engine, "finished")
    # ticker pushes while running (STATUS_INTERVAL 0.1 s)
    assert len([s for s in seen if s["state"] == "running"]) >= 3
    assert seen[-1]["state"] == "finished"


async def test_speaker_already_playing_does_not_count_as_fresh(hass, rig):
    hass.states.async_set(SPEAKER, "playing", {"media_content_id": "old-song"})
    rig.play_delay = 0.2
    await save(rig, [seg(0, 0.0, 0.5, in_=20.0, cues=[on(0.1, brightness=1)])])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    t_play = next(t for t, dom, svc, _ in rig.timeline if svc == "play_media")
    t_seek = next(t for t, dom, svc, _ in rig.timeline if svc == "media_seek")
    assert t_seek - t_play >= 0.19  # waited for the new song, not the old state
    (t, _), = rig.timeline_since_play("light", "turn_on")
    assert t == pytest.approx(20.1, abs=0.06)


async def test_second_segment_while_still_playing_waits_for_new_song(hass, rig):
    segs = [seg(0, 0.0, 0.3), seg(1, 0.3, 0.4, in_=10.0, cues=[on(0.1, brightness=2)])]
    await save(rig, segs)
    rig.play_delay = 0.25
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    plays = [t for t, dom, svc, _ in rig.timeline if svc == "play_media"]
    seek = next(t for t, dom, svc, _ in rig.timeline if svc == "media_seek")
    assert len(plays) == 2
    assert seek - plays[1] >= 0.24
    assert rig.engine.status()["state"] == "finished"


async def test_play_fallback_when_speaker_reports_nothing(hass, rig):
    # Same content id before and after, state stays "playing", no new events.
    hass.states.async_set(SPEAKER, "playing", {"media_content_id": "spotify:track:t0"})
    rig.silent_play = True
    await save(rig, [seg(0, 0.0, 0.4, in_=10.0)])
    await rig.engine.async_start("s1", rehearsal=True)
    await asyncio.sleep(0.15)
    assert rig.calls("media_player", "media_seek") == []  # still waiting
    await wait_state(rig.engine, "finished")
    t_play = next(t for t, dom, svc, _ in rig.timeline if svc == "play_media")
    t_seek = next(t for t, dom, svc, _ in rig.timeline if svc == "media_seek")
    assert 0.29 <= t_seek - t_play < 0.6


async def test_whole_second_source_holds_early_cues(hass, rig):
    rig.source_cls = WholeSecondSource
    await save(rig, [seg(0, 0.0, 2.0, cues=[
        on(0.0, brightness=1), on(0.3, brightness=2), on(0.6, brightness=3), on(1.4, brightness=4)])])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "running")
    await asyncio.sleep(0.4)
    # t=0 cue fired at once; the 0.3 and 0.6 s cues are held while the lock is a guess.
    assert [c.data["brightness"] for c in rig.light_on] == [1]
    await wait_state(rig.engine, "finished")
    times = {d["brightness"]: t for t, d in rig.timeline_since_play("light", "turn_on")}
    assert times[1] < 0.2
    # Released once the lock narrowed below 0.35 s (after about 0.65 s of an unchanged reading).
    assert 0.55 < times[2] < 1.3 and 0.55 < times[3] < 1.3
    assert times[4] == pytest.approx(1.4, abs=0.08)


async def test_reveal_now_resends(hass, rig):
    await save(rig, [seg(0, 0.0, 3.0, cues=reveal_cues(2.5))])
    await rig.storage.async_set_choice("s1", "a")
    await rig.engine.async_start("s1")
    await wait_state(rig.engine, "running")
    await rig.engine.async_reveal_now()
    await asyncio.sleep(0.8)  # 5 resends at 0.1 s
    assert len(rig.light_on) == 6 and len(rig.switch_on) == 6
    assert all(c.data["rgb_color"] == [255, 105, 180] for c in rig.light_on)


@pytest.mark.parametrize("mode", ["sealed_b", "rehearsal"])
async def test_real_compiler_output(hass, rig, hass_ws_client, monkeypatch, mode):
    import json
    from pathlib import Path

    monkeypatch.setattr(engine_mod, "RESEND_INTERVAL", 100.0)  # keep the order clean
    fx = json.loads((Path(__file__).parent / "fixtures" / "compiled_short.json").read_text())
    compiled, show_id = fx["compiled"], fx["show"]["id"]
    ws = await hass_ws_client(hass)
    await ws.send_json({"id": 1, "type": "limelight/shows/save", "show": fx["show"], "compiled": compiled})
    assert (await ws.receive_json())["success"]

    rig.speaker = compiled["speaker"]
    hass.states.async_set(rig.speaker, "idle")
    if mode == "sealed_b":
        await rig.storage.async_set_choice(show_id, "b")
    await rig.engine.async_start(show_id, rehearsal=(mode == "rehearsal"))
    await wait_state(rig.engine, "finished", timeout=15)

    seg1, seg2 = compiled["segments"]
    lights = [c for c in rig.timeline if c[1] in ("light", "switch")]
    got = [(f"{dom}.{svc}", d) for _, dom, svc, d in lights]

    def expected(cue):
        return (cue["service"], {"entity_id": cue["entity_ids"], **cue["data"]})

    # Song one: every cue, in order, with its data.
    assert got[: len(seg1["cues"])] == [expected(c) for c in seg1["cues"]]
    rest = got[len(seg1["cues"]):]

    # The jump: every entity in compiled.lights goes off before song two's cues.
    off_ids = [e for svc, d in rest[:2] for e in d["entity_id"]]
    assert sorted(off_ids) == sorted(compiled["lights"])
    assert rest[0] == ("light.turn_off", {"entity_id": ["light.lamp", "light.hall"], "transition": 0})
    assert rest[1] == ("switch.turn_off", {"entity_id": ["switch.tree_pink", "switch.tree_blue", "switch.plug"]})
    rest = rest[2:]

    # Song two: plain cue, pair reveal, rgb reveal.
    lamp_off = seg2["cues"][0]
    assert rest[0] == expected(lamp_off)
    if mode == "sealed_b":
        assert rest[1] == ("switch.turn_on", {"entity_id": ["switch.tree_blue"]})
        assert rest[2] == ("switch.turn_off", {"entity_id": ["switch.tree_pink"]})
        color = [88, 182, 255]
    else:
        assert rest[1] == ("switch.turn_on", {"entity_id": ["switch.tree_pink", "switch.tree_blue"]})
        assert rest[2] == ("light.turn_on", {"entity_id": ["light.lamp"], "brightness": 255,
                                             "transition": 0, "rgb_color": [255, 198, 74]})
        color = None
    if color:
        assert rest[3] == ("light.turn_on", {"entity_id": ["light.lamp"], "brightness": 255,
                                             "transition": 0, "rgb_color": color})
        assert len(rest) == 4
    else:
        assert len(rest) == 3

    # Speaker: volume, song one, then mute / song two / seek(10) / unmute.
    media = [(svc, d) for _, dom, svc, d in rig.timeline if dom == "media_player"]
    assert [m[0] for m in media] == ["volume_set", "play_media", "volume_mute", "play_media",
                                     "media_seek", "volume_mute"]
    assert media[0][1]["volume_level"] == 0.4
    assert media[2][1]["is_volume_muted"] is True and media[5][1]["is_volume_muted"] is False
    assert media[3][1]["media_content_id"] == "spotify:track:two"
    assert media[4][1]["seek_position"] == 10


async def test_speaker_stuck_paused_gets_a_play_nudge(hass, rig, monkeypatch):
    """Sonos sometimes loads the song and sits paused; the engine presses play."""
    monkeypatch.setattr(engine_mod, "SPEAKER_TIMEOUT", 1.0)
    monkeypatch.setattr(engine_mod, "PLAY_NUDGE_AFTER", 0.1)
    monkeypatch.setattr(engine_mod, "PLAY_NUDGE_EVERY", 0.2)
    rig.stuck_plays = 1
    await save(rig, [seg(0, 0.0, 0.3, cues=[on(0.1, brightness=9)])])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    assert len(rig.calls("media_player", "media_play")) == 1
    assert len(rig.calls("media_player", "play_media")) == 1
    (t, _), = rig.timeline_since_play("light", "turn_on")
    assert t == pytest.approx(0.1, abs=0.06)  # cues are timed from the real start


async def test_stop_while_muted_unmutes(hass, rig, monkeypatch):
    """Stopping during a muted mid-song start must not leave the speaker muted."""
    monkeypatch.setattr(engine_mod, "SPEAKER_TIMEOUT", 2.0)
    rig.never_plays = True
    await save(rig, [seg(0, 0.0, 0.4, in_=30.0)])
    await rig.engine.async_start("s1", rehearsal=True)
    await asyncio.sleep(0.1)
    await rig.engine.async_stop()
    await hass.async_block_till_done()
    mutes = rig.calls("media_player", "volume_mute")
    assert [m["is_volume_muted"] for m in mutes] == [True, False]
    # The pause goes first, so no moment of the muted song can be heard.
    assert _speaker_tail(rig) == ["media_pause", "volume_mute"]


def _speaker_tail(rig):
    """The last pause and mute calls, in order, ignoring play retries."""
    names = [svc for _, dom, svc, _ in rig.timeline
             if dom == "media_player" and svc in ("media_pause", "volume_mute")]
    return names[-2:]


async def test_speaker_that_never_starts_is_paused_then_unmuted(hass, rig, monkeypatch):
    """After asking it to play many times, the engine stops a late start, then unmutes."""
    monkeypatch.setattr(engine_mod, "PLAY_NUDGE_AFTER", 0.1)
    monkeypatch.setattr(engine_mod, "PLAY_NUDGE_EVERY", 0.1)
    rig.never_plays = True
    await save(rig, [seg(0, 0.0, 0.4, in_=30.0)])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "error")
    await hass.async_block_till_done()
    mutes = rig.calls("media_player", "volume_mute")
    assert [m["is_volume_muted"] for m in mutes] == [True, False]
    assert _speaker_tail(rig) == ["media_pause", "volume_mute"]


async def test_stop_does_not_hang_on_a_speaker_that_never_pauses(hass, rig, monkeypatch):
    monkeypatch.setattr(engine_mod, "PAUSE_TIMEOUT", 0.2)
    monkeypatch.setattr(engine_mod, "SPEAKER_TIMEOUT", 2.0)
    rig.never_plays = True
    rig.pause_hangs = True
    await save(rig, [seg(0, 0.0, 0.4, in_=30.0)])
    await rig.engine.async_start("s1", rehearsal=True)
    await asyncio.sleep(0.1)
    await asyncio.wait_for(rig.engine.async_stop(), 2.0)
    assert rig.engine.state == "idle"
    mutes = rig.calls("media_player", "volume_mute")
    assert [m["is_volume_muted"] for m in mutes] == [True, False]


async def test_muted_speaker_is_unmuted_at_start(hass, rig):
    hass.states.async_set(rig.speaker, "paused", {"is_volume_muted": True})
    await save(rig, [seg(0, 0.0, 0.2)])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    mutes = rig.calls("media_player", "volume_mute")
    assert [m["is_volume_muted"] for m in mutes] == [False]


# --------------------------------------------------------------- markers


def marker(t, service="scene.turn_on", entity="scene.party", **data):
    return {"t": t, "service": service, "entity_ids": [entity], "data": data, "marker": True}


def call(service, entity, **data):
    return {"service": service, "entity_ids": [entity], "data": data}


def pick_reveal(t=0.05, rehearsal=True):
    return {
        "t": t, "service": "", "entity_ids": [], "data": {}, "marker": True,
        "reveal": {
            "kind": "pick",
            "a": call("scene.turn_on", "scene.pink_tree"),
            "b": call("light.turn_on", "light.tree", effect="Blue sparkle"),
            "rehearsal": call("scene.turn_on", "scene.gold_tree") if rehearsal else None,
        },
    }


@pytest.fixture
def scenes(hass):
    return {
        "scene": async_mock_service(hass, "scene", "turn_on"),
        "script": async_mock_service(hass, "script", "turn_on"),
        "automation": async_mock_service(hass, "automation", "trigger"),
    }


async def test_run_markers_call_their_service_on_time(hass, rig, scenes):
    cues = [
        marker(0.1),
        marker(0.15, "script.turn_on", "script.confetti"),
        marker(0.2, "automation.trigger", "automation.party_mode"),
        marker(0.25, "light.turn_on", "light.tree", effect="Night Sky"),
    ]
    await save(rig, [seg(dur=0.4, cues=cues)])
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    assert [c.data["entity_id"] for c in scenes["scene"]] == [["scene.party"]]
    assert [c.data["entity_id"] for c in scenes["script"]] == [["script.confetti"]]
    assert [c.data["entity_id"] for c in scenes["automation"]] == [["automation.party_mode"]]
    assert rig.light_on[0].data == {"entity_id": ["light.tree"], "effect": "Night Sky"}
    (t, _), = rig.timeline_since_play("scene", "turn_on")
    assert t == pytest.approx(0.1, abs=0.06)


@pytest.mark.parametrize("choice", ["a", "b"])
async def test_reveal_marker_runs_the_sealed_pick_once(hass, rig, scenes, choice):
    await save(rig, [seg(dur=0.3, cues=[pick_reveal()])])
    await rig.storage.async_set_choice("s1", choice)
    await rig.engine.async_start("s1")
    await wait_state(rig.engine, "finished")
    await asyncio.sleep(0.7)  # past RESEND_DURATION: a pick is never re-sent
    if choice == "a":
        assert [c.data["entity_id"] for c in scenes["scene"]] == [["scene.pink_tree"]]
        assert rig.light_on == []
    else:
        assert scenes["scene"] == []
        assert [c.data for c in rig.light_on] == [{"entity_id": ["light.tree"], "effect": "Blue sparkle"}]
    msg = rig.engine.status()["message"].lower()
    assert "pink" not in msg and "blue" not in msg


async def test_reveal_marker_uses_rehearsal_pick_in_rehearsal_and_when_unsealed(hass, rig, scenes):
    await save(rig, [seg(dur=0.2, cues=[pick_reveal()])])
    await rig.storage.async_set_choice("s1", "a")
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    assert [c.data["entity_id"] for c in scenes["scene"]] == [["scene.gold_tree"]]
    assert "rehearsal" in rig.engine.status()["message"].lower()

    await rig.storage.async_clear_choice("s1")
    await rig.engine.async_start("s1")
    await wait_state(rig.engine, "finished")
    assert [c.data["entity_id"] for c in scenes["scene"]] == [["scene.gold_tree"], ["scene.gold_tree"]]
    assert "sealed" in rig.engine.status()["message"].lower()


async def test_reveal_marker_without_rehearsal_pick_does_nothing_in_rehearsal(hass, rig, scenes):
    await save(rig, [seg(dur=0.2, cues=[pick_reveal(rehearsal=False)])])
    await rig.storage.async_set_choice("s1", "b")
    await rig.engine.async_start("s1", rehearsal=True)
    await wait_state(rig.engine, "finished")
    assert scenes["scene"] == [] and rig.light_on == []


async def test_reveal_now_runs_the_pick_once_and_resends_colors(hass, rig, scenes):
    cues = [pick_reveal(1.5), reveal_cues(1.5)[0]]
    await save(rig, [seg(0, 0.0, 2.0, cues=cues)])
    await rig.storage.async_set_choice("s1", "a")
    await rig.engine.async_start("s1")
    await wait_state(rig.engine, "running")
    await rig.engine.async_reveal_now()
    await asyncio.sleep(0.7)
    assert [c.data["entity_id"] for c in scenes["scene"]] == [["scene.pink_tree"]]
    assert len([c for c in rig.light_on if "rgb_color" in c.data]) == 1 + 5


async def test_starting_later_skips_earlier_markers(hass, rig, scenes):
    cues = [marker(0.1), on(0.2, brightness=3), marker(0.6, entity="scene.finale")]
    await save(rig, [seg(0, 0.0, 1.0, in_=10.0, cues=cues)])
    await rig.engine.async_start("s1", rehearsal=True, from_t=0.4)
    await wait_state(rig.engine, "finished")
    assert [c.data["entity_id"] for c in scenes["scene"]] == [["scene.finale"]]
    assert [c.data["brightness"] for c in rig.light_on] == [3]  # lights still catch up


async def test_failed_reveal_pick_does_not_name_it_in_the_log(hass, rig, caplog):
    # No script service is registered, so Home Assistant refuses the call.
    cue = pick_reveal()
    cue["reveal"]["a"] = call("script.turn_on", "script.pink_tree")
    await save(rig, [seg(dur=0.2, cues=[cue])])
    await rig.storage.async_set_choice("s1", "a")
    await rig.engine.async_start("s1")
    await wait_state(rig.engine, "finished")
    # Home Assistant's own log, at the levels it keeps (the test harness logs storage at DEBUG).
    logged = [f"{r.getMessage()} {r.exc_text or ''}" for r in caplog.records if r.levelno >= logging.INFO]
    assert any("reveal marker could not run" in m for m in logged)
    assert not any("pink_tree" in m for m in logged)
