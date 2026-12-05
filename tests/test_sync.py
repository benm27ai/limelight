"""PositionLock is pure, so it is tested without Home Assistant."""

import asyncio
from types import SimpleNamespace

from custom_components.limelight.sync import (
    PositionLock,
    SocoSource,
    StateSource,
    make_source,
    parse_soco_position,
)


def test_empty_lock():
    lock = PositionLock()
    assert lock.estimate() is None
    assert lock.width() is None
    assert lock.quality() == "none"


def test_single_observation_has_width_up_to_one_second():
    lock = PositionLock()
    lock.add(10.0, 10.02, 3)
    # start in (10 - 3 - 1, 10.02 - 3] = (6, 7.02]
    assert abs(lock.width() - 1.02) < 1e-9
    assert abs(lock.estimate() - 6.51) < 1e-9
    assert lock.quality() == "coarse"


def test_interval_narrows_as_second_boundaries_are_seen():
    true_start = 100.37
    lock = PositionLock()
    widths = []
    t = 101.0
    while t < 104.0:
        before, after = t, t + 0.01
        lock.add(before, after, int(after - true_start))
        widths.append(lock.width())
        t += 0.12
    assert widths[-1] < widths[0]
    assert widths[-1] < 0.15
    assert abs(lock.estimate() - true_start) < 0.1
    assert all(b <= a + 1e-9 for a, b in zip(widths, widths[1:]))


def test_becomes_tight():
    true_start = 50.0
    lock = PositionLock()
    t = 51.0
    while t < 58.0:
        lock.add(t, t + 0.005, int(t + 0.005 - true_start))
        t += 0.03
    assert lock.width() < 0.08
    assert lock.quality() == "tight"
    assert abs(lock.estimate() - true_start) < 0.05


def test_reset_on_inconsistent_observation():
    lock = PositionLock()
    for i in range(30):
        t = 10 + i * 0.1
        lock.add(t, t + 0.01, int(t - 5))
    before = lock.estimate()
    assert abs(before - 5) < 0.2
    # A seek: the speaker now says position 40 at the same wall time.
    lock.add(14.0, 14.01, 40)
    assert lock.resets == 1
    assert abs(lock.estimate() - (14.0 - 40 - 0.5)) < 0.6
    assert lock.width() > 0.9


def test_explicit_reset():
    lock = PositionLock()
    lock.add(1, 1.1, 0)
    lock.reset()
    assert lock.estimate() is None


def test_resolution_param_for_fine_sources():
    lock = PositionLock()
    lock.add(20.0, 20.0, 5.0, resolution=0.3)
    assert abs(lock.width() - 0.3) < 1e-9


def test_parse_soco_position():
    assert parse_soco_position("0:01:23") == 83
    assert parse_soco_position("1:00:00") == 3600
    assert parse_soco_position("NOT_IMPLEMENTED") is None
    assert parse_soco_position(None) is None
    assert parse_soco_position("") is None


async def test_make_source_falls_back_without_soco(hass):
    source = await make_source(hass, "media_player.nothing")
    assert isinstance(source, StateSource)


async def test_make_source_survives_broken_hass():
    class Broken:
        @property
        def data(self):
            raise RuntimeError("boom")

    source = await make_source(Broken(), "media_player.x")
    assert isinstance(source, StateSource)


async def test_make_source_uses_soco_when_found(hass):
    soco = SimpleNamespace(get_current_track_info=lambda: {"position": "0:00:07"})
    entity = SimpleNamespace(speaker=SimpleNamespace(soco=soco))
    hass.data["media_player"] = SimpleNamespace(get_entity=lambda eid: entity)
    source = await make_source(hass, "media_player.sonos")
    assert isinstance(source, SocoSource)
    before, after, pos = await source.sample()
    assert pos == 7 and after >= before


async def test_soco_source_falls_back_after_failures(hass):
    def boom():
        raise OSError("speaker offline")

    source = SocoSource(hass, "media_player.sonos", SimpleNamespace(get_current_track_info=boom))
    for _ in range(SocoSource.MAX_FAILURES):
        assert await source.sample() is None
    assert source.using_fallback
    assert await source.sample() is None  # no state, still no exception


async def test_state_source_extrapolates(hass):
    from homeassistant.util import dt as dt_util

    hass.states.async_set(
        "media_player.sonos",
        "playing",
        {"media_position": 10, "media_position_updated_at": dt_util.utcnow()},
    )
    source = StateSource(hass, "media_player.sonos")
    before, after, pos = await source.sample()
    assert before == after
    assert 9.8 < pos < 10.3
    hass.states.async_set("media_player.sonos", "paused", {})
    assert await source.sample() is None
