"""Persistent storage for shows and the sealed reveal answer."""

from __future__ import annotations

import copy
import secrets
from typing import Any

from homeassistant.core import HomeAssistant
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from .const import DOMAIN, STORAGE_SEALED, STORAGE_SHOWS, STORAGE_VERSION
from .history import ShowHistory


class LimelightStorage:
    """Shows (with compiled cue lists) and the private sealed answers."""

    def __init__(self, hass: HomeAssistant) -> None:
        self.hass = hass
        self._shows_store: Store = Store(hass, STORAGE_VERSION, STORAGE_SHOWS)
        self._sealed_store: Store = Store(
            hass, STORAGE_VERSION, STORAGE_SEALED, private=True
        )
        self._shows: dict[str, dict[str, Any]] = {}
        self._answers: dict[str, dict[str, Any]] = {}
        self._tokens: dict[str, dict[str, Any]] = {}
        self.history = ShowHistory(hass)

    async def async_load(self) -> None:
        data = await self._shows_store.async_load() or {}
        self._shows = dict(data.get("shows") or {})
        sealed = await self._sealed_store.async_load() or {}
        self._answers = dict(sealed.get("answers") or {})
        self._tokens = dict(sealed.get("tokens") or {})
        await self.history.async_load()
        # A deleted show keeps its sealed answer until it can no longer be brought back.
        purged = [i for i in self.history.purge() if i not in self._shows]
        if any(self._answers.pop(i, None) for i in purged):
            await self._save_sealed()

    # ----- shows -----

    def list_shows(self) -> list[dict[str, Any]]:
        out = []
        for show_id, entry in self._shows.items():
            show = entry.get("show") or {}
            out.append(
                {
                    "id": show.get("id", show_id),
                    "name": show.get("name", ""),
                    "rev": show.get("rev", 0),
                    "updatedAt": show.get("updatedAt"),
                }
            )
        out.sort(key=lambda s: s.get("updatedAt") or "", reverse=True)
        return out

    def get_show(self, show_id: str) -> dict[str, Any] | None:
        entry = self._shows.get(show_id)
        return copy.deepcopy(entry["show"]) if entry else None

    def get_compiled(self, show_id: str) -> dict[str, Any] | None:
        entry = self._shows.get(show_id)
        compiled = entry.get("compiled") if entry else None
        return compiled if isinstance(compiled, dict) else None

    def rev_of(self, show_id: str) -> int | None:
        """The stored rev of a show, or None if there is no such show."""
        record = self._shows.get(show_id)
        if record is None:
            return None
        rev = (record.get("show") or {}).get("rev", 0)
        return rev if isinstance(rev, int) else 0

    async def async_save_show(
        self,
        show: dict[str, Any],
        compiled: dict[str, Any] | None,
        keep_version: bool = False,
    ) -> int:
        """Store a show. The backend owns ``rev`` and ``updatedAt``.

        The version being replaced goes into the history (at most one per 5 minutes, or
        always with ``keep_version``, which a restore uses).
        """
        show = copy.deepcopy(show)
        show_id = str(show["id"])
        previous = self._shows.get(show_id)
        if previous:
            self.history.capture(previous.get("show") or {}, force=keep_version)
        self.history.undelete(show_id)
        if compiled is None:
            compiled = (previous or {}).get("compiled") or {}
        compiled = copy.deepcopy(compiled)
        prev_rev = (previous or {}).get("show", {}).get("rev", 0)
        rev = (prev_rev if isinstance(prev_rev, int) else 0) + 1
        show["rev"] = rev
        show["updatedAt"] = dt_util.utcnow().isoformat()
        compiled["rev"] = rev
        compiled.setdefault("showId", show_id)
        self._shows[show_id] = {"show": show, "compiled": compiled}
        await self._save_shows()
        return rev

    async def async_delete_show(self, show_id: str) -> None:
        """Delete a show. It stays in the history for 30 days, with its sealed answer,
        so it can be brought back; its keeper links stop working now."""
        previous = self._shows.pop(show_id, None)
        if previous:
            self.history.capture(previous.get("show") or {}, force=True)
            self.history.mark_deleted(show_id)
        for token in [t for t, v in self._tokens.items() if v.get("showId") == show_id]:
            del self._tokens[token]
        await self._save_shows()
        await self._save_sealed()

    async def _save_shows(self) -> None:
        await self._shows_store.async_save({"shows": self._shows})

    # ----- sealed answers and keeper tokens -----

    async def _save_sealed(self) -> None:
        await self._sealed_store.async_save(
            {"answers": self._answers, "tokens": self._tokens}
        )

    def get_choice(self, show_id: str) -> str | None:
        """Internal use by the engine only. Never send this to a client."""
        answer = self._answers.get(show_id)
        choice = answer.get("choice") if answer else None
        return choice if choice in ("a", "b") else None

    def keeper_status(self, show_id: str) -> dict[str, Any]:
        answer = self._answers.get(show_id)
        has_link = any(
            v.get("showId") == show_id and not v.get("used")
            for v in self._tokens.values()
        )
        return {
            "sealed": answer is not None,
            "sealedAt": answer.get("sealedAt") if answer else None,
            "hasLink": has_link,
        }

    async def async_create_token(self, show_id: str) -> str:
        """New keeper link. Earlier unused links for the show stop working."""
        for token in [
            t
            for t, v in self._tokens.items()
            if v.get("showId") == show_id and not v.get("used")
        ]:
            del self._tokens[token]
        token = secrets.token_urlsafe(24)
        self._tokens[token] = {
            "showId": show_id,
            "createdAt": dt_util.utcnow().isoformat(),
            "used": False,
        }
        await self._save_sealed()
        return token

    def show_for_token(self, token: str) -> str | None:
        """Show id for a valid unused token, else None."""
        entry = self._tokens.get(token)
        if not entry or entry.get("used"):
            return None
        show_id = entry.get("showId")
        if show_id not in self._shows:
            return None
        return show_id

    async def async_seal_with_token(self, token: str, choice: str) -> bool:
        show_id = self.show_for_token(token)
        if show_id is None or choice not in ("a", "b"):
            return False
        # Mark used before awaiting so a double submit cannot seal twice.
        self._tokens[token]["used"] = True
        self._answers[show_id] = {
            "choice": choice,
            "sealedAt": dt_util.utcnow().isoformat(),
        }
        await self._save_sealed()
        return True

    async def async_set_choice(self, show_id: str, choice: str) -> None:
        self._answers[show_id] = {
            "choice": choice,
            "sealedAt": dt_util.utcnow().isoformat(),
        }
        await self._save_sealed()

    async def async_clear_choice(self, show_id: str) -> None:
        self._answers.pop(show_id, None)
        for token in [
            t
            for t, v in self._tokens.items()
            if v.get("showId") == show_id and not v.get("used")
        ]:
            del self._tokens[token]
        await self._save_sealed()


def get_storage(hass: HomeAssistant) -> LimelightStorage | None:
    data = hass.data.get(DOMAIN)
    return data.get("storage") if data else None
