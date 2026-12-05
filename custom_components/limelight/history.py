"""Earlier versions of shows, kept so a mistake or an overwrite can be undone."""

from __future__ import annotations

import copy
import hashlib
from datetime import datetime, timedelta
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import STORAGE_HISTORY, STORAGE_VERSION

MAX_VERSIONS = 40  # per show, oldest dropped first
SPACING = timedelta(minutes=5)  # autosave runs constantly; keep one version per 5 minutes
DELETED_KEEP = timedelta(days=30)  # how long a deleted show can be brought back
SAVE_DELAY = 10  # seconds; history writes are batched
PHOTO_REF = "limelight-photo:"


def _parse(value: Any) -> datetime | None:
    if not isinstance(value, str):
        return None
    return dt_util.parse_datetime(value)


def summary(show: dict[str, Any]) -> dict[str, int]:
    """Counts that help tell versions apart."""
    tracks = show.get("tracks") or []
    return {
        "songs": len(show.get("segments") or []),
        "lights": len(show.get("fixtures") or []),
        "clips": sum(len(t.get("clips") or []) for t in tracks if isinstance(t, dict)),
        "markers": len(show.get("markers") or []),
    }


class ShowHistory:
    """{shows: {id: {name, deletedAt, versions: [{rev, savedAt, name, show}]}}, photos: {key: data URL}}.

    The stage photo can be large and rarely changes, so versions share one copy of each photo.
    Show documents never contain the sealed answer, so nothing here is secret.
    """

    def __init__(self, hass: HomeAssistant) -> None:
        self._store: Store = Store(hass, STORAGE_VERSION, STORAGE_HISTORY)
        self._shows: dict[str, dict[str, Any]] = {}
        self._photos: dict[str, str] = {}

    async def async_load(self) -> None:
        data = await self._store.async_load() or {}
        self._shows = dict(data.get("shows") or {})
        self._photos = dict(data.get("photos") or {})

    def _data(self) -> dict[str, Any]:
        return {"shows": self._shows, "photos": self._photos}

    def _schedule_save(self) -> None:
        self._store.async_delay_save(self._data, SAVE_DELAY)

    async def async_flush(self) -> None:
        """Write now (when Limelight is unloaded, so nothing waiting is lost)."""
        await self._store.async_save(self._data())

    # ----- photos -----

    def _pack(self, show: dict[str, Any]) -> dict[str, Any]:
        doc = copy.deepcopy(show)
        stage = doc.get("stage")
        photo = stage.get("photo") if isinstance(stage, dict) else None
        if isinstance(photo, str) and photo.startswith("data:"):
            key = hashlib.sha1(photo.encode()).hexdigest()[:20]  # noqa: S324 - a name, not security
            self._photos[key] = photo
            stage["photo"] = PHOTO_REF + key
        return doc

    def _unpack(self, doc: dict[str, Any]) -> dict[str, Any]:
        doc = copy.deepcopy(doc)
        stage = doc.get("stage")
        photo = stage.get("photo") if isinstance(stage, dict) else None
        if isinstance(photo, str) and photo.startswith(PHOTO_REF):
            stage["photo"] = self._photos.get(photo[len(PHOTO_REF):])
        return doc

    def _prune_photos(self) -> None:
        used = set()
        for entry in self._shows.values():
            for version in entry.get("versions") or []:
                photo = ((version.get("show") or {}).get("stage") or {}).get("photo")
                if isinstance(photo, str) and photo.startswith(PHOTO_REF):
                    used.add(photo[len(PHOTO_REF):])
        for key in [k for k in self._photos if k not in used]:
            del self._photos[key]

    # ----- writing -----

    def capture(self, show: dict[str, Any], force: bool = False) -> bool:
        """Keep `show` (a version about to be replaced) unless one was kept under 5 minutes before it."""
        show_id = str(show.get("id") or "")
        if not show_id:
            return False
        entry = self._shows.setdefault(show_id, {"name": "", "deletedAt": None, "versions": []})
        entry["name"] = show.get("name", "") or entry.get("name", "")
        versions = entry.setdefault("versions", [])
        rev = show.get("rev", 0)
        if versions and versions[-1].get("rev") == rev:
            return False  # already kept
        saved_at = show.get("updatedAt") or dt_util.utcnow().isoformat()
        if not force and versions:
            last, cur = _parse(versions[-1].get("savedAt")), _parse(saved_at)
            if last and cur and cur - last < SPACING:
                return False
        versions.append({"rev": rev, "savedAt": saved_at, "name": show.get("name", ""), "show": self._pack(show)})
        del versions[:-MAX_VERSIONS]
        self._prune_photos()
        self._schedule_save()
        return True

    def mark_deleted(self, show_id: str) -> None:
        entry = self._shows.get(show_id)
        if entry is not None:
            entry["deletedAt"] = dt_util.utcnow().isoformat()
            self._schedule_save()

    def undelete(self, show_id: str) -> None:
        entry = self._shows.get(show_id)
        if entry is not None and entry.get("deletedAt"):
            entry["deletedAt"] = None
            self._schedule_save()

    def purge(self) -> list[str]:
        """Forget deleted shows older than 30 days. Returns their ids."""
        now = dt_util.utcnow()
        gone = []
        for show_id, entry in list(self._shows.items()):
            deleted = _parse(entry.get("deletedAt"))
            if deleted and now - deleted > DELETED_KEEP:
                del self._shows[show_id]
                gone.append(show_id)
        if gone:
            self._prune_photos()
            self._schedule_save()
        return gone

    # ----- reading -----

    def versions(self, show_id: str) -> list[dict[str, Any]]:
        """Kept versions of a show, newest first, without the documents."""
        entry = self._shows.get(show_id) or {}
        out = [
            {"rev": v.get("rev"), "savedAt": v.get("savedAt"), "name": v.get("name", ""), **summary(v.get("show") or {})}
            for v in entry.get("versions") or []
        ]
        out.reverse()
        return out

    def get(self, show_id: str, rev: int) -> dict[str, Any] | None:
        entry = self._shows.get(show_id) or {}
        for version in entry.get("versions") or []:
            if version.get("rev") == rev:
                return self._unpack(version.get("show") or {})
        return None

    def deleted(self) -> list[dict[str, Any]]:
        out = [
            {"id": show_id, "name": entry.get("name", ""), "deletedAt": entry["deletedAt"],
             "versions": len(entry.get("versions") or [])}
            for show_id, entry in self._shows.items()
            if entry.get("deletedAt") and entry.get("versions")
        ]
        out.sort(key=lambda d: d["deletedAt"], reverse=True)
        return out

    def is_deleted(self, show_id: str) -> bool:
        return bool((self._shows.get(show_id) or {}).get("deletedAt"))
