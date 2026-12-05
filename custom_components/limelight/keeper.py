"""The keeper page: a no-login, one-time page where someone seals the reveal color."""

from __future__ import annotations

import html
import re
from typing import Any

from aiohttp import web

from homeassistant.components.http import HomeAssistantView

from .const import DOMAIN, KEEPER_URL

_HEX = re.compile(r"^#[0-9a-fA-F]{6}$")

_HEADERS = {
    "Cache-Control": "no-store",
    "Referrer-Policy": "no-referrer",
    "X-Robots-Tag": "noindex",
    "Content-Security-Policy": (
        "default-src 'none'; style-src 'unsafe-inline'; "
        "script-src 'unsafe-inline'; form-action 'self'; base-uri 'none'"
    ),
}

_CSS = """
*{box-sizing:border-box}
body{margin:0;background:#0D0E13;color:#EEECF3;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;
min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px}
main{width:100%;max-width:420px;text-align:center}
h1{font-size:1.5rem;margin:0 0 .4rem}
p{color:#B9B6C6;line-height:1.45;margin:.4rem 0 1.4rem}
.show{font-size:1.1rem;color:#EEECF3;font-weight:600}
button{display:flex;align-items:center;justify-content:center;gap:.7rem;width:100%;min-height:76px;margin:0 0 14px;
border-radius:18px;border:2px solid #3A3C4A;background:#1A1C26;color:#EEECF3;font-size:1.4rem;font-weight:600;cursor:pointer}
button:active{background:#262938}
button.go{background:#EEECF3;color:#0D0E13;border-color:#EEECF3}
button.quiet{font-size:1.05rem;min-height:56px;color:#B9B6C6}
.dot{width:22px;height:22px;border-radius:50%;border:2px solid #EEECF3;flex:none}
#confirm{display:none}
.big{font-size:1.9rem;font-weight:700;margin:.2rem 0 1rem}
"""

_JS = """
(function(){
var form=document.getElementById('f'),pick=document.getElementById('pick'),
confirm=document.getElementById('confirm'),name=document.getElementById('cname'),
val=document.getElementById('cval'),btns=pick.querySelectorAll('button[data-choice]');
for(var i=0;i<btns.length;i++){btns[i].addEventListener('click',function(e){
e.preventDefault();val.value=this.getAttribute('data-choice');
name.textContent=this.getAttribute('data-name');pick.style.display='none';confirm.style.display='block';});}
document.getElementById('back').addEventListener('click',function(e){e.preventDefault();
confirm.style.display='none';pick.style.display='block';});
})();
"""


def _page(title: str, body: str, script: str = "") -> str:
    return (
        '<!doctype html><html lang="en"><head><meta charset="utf-8">'
        '<meta name="viewport" content="width=device-width,initial-scale=1">'
        '<meta name="robots" content="noindex">'
        f"<title>{html.escape(title)}</title><style>{_CSS}</style></head>"
        f"<body><main>{body}</main>"
        + (f"<script>{script}</script>" if script else "")
        + "</body></html>"
    )


def _not_found() -> web.Response:
    body = (
        "<h1>This link is not available</h1>"
        "<p>It may have been used already, or replaced by a newer link. "
        "Ask for a fresh one.</p>"
    )
    return web.Response(
        text=_page("Limelight", body),
        status=404,
        content_type="text/html",
        headers=_HEADERS,
    )


def _color(value: Any) -> str:
    return value if isinstance(value, str) and _HEX.match(value) else "#888888"


class LimelightKeeperView(HomeAssistantView):
    """One-time page for choosing the reveal color. No login."""

    url = KEEPER_URL + "/{token}"
    name = "api:limelight:keeper"
    requires_auth = False
    cors_allowed = False

    def _storage(self, request: web.Request):
        hass = request.app["hass"]
        data = hass.data.get(DOMAIN)
        return data["storage"] if data else None

    async def get(self, request: web.Request, token: str) -> web.Response:
        storage = self._storage(request)
        show_id = storage.show_for_token(token) if storage else None
        show = storage.get_show(show_id) if show_id else None
        if show is None:
            return _not_found()
        reveal = show.get("reveal") or {}
        buttons = []
        for key in ("a", "b"):
            opt = reveal.get(key) or {}
            label = str(opt.get("name") or key.upper())
            buttons.append(
                f'<button type="submit" name="choice" value="{key}" '
                f'data-choice="{key}" data-name="{html.escape(label, quote=True)}">'
                f'<span class="dot" style="background:{_color(opt.get("color"))}"></span>'
                f"{html.escape(label)}</button>"
            )
        body = (
            "<h1>Choose the reveal</h1>"
            f'<p>For <span class="show">{html.escape(str(show.get("name") or "the show"))}</span>. '
            "Pick one. Nobody else will see your choice.</p>"
            '<form id="f" method="post">'
            f'<div id="pick">{"".join(buttons)}</div>'
            '<div id="confirm"><p>You chose</p><div class="big" id="cname"></div>'
            '<p>This is final once you seal it.</p>'
            '<input type="hidden" name="choice" id="cval" value="">'
            '<button type="submit" class="go">Yes, seal it</button>'
            '<button type="button" class="quiet" id="back">Go back</button></div>'
            "</form>"
        )
        return web.Response(
            text=_page("Limelight keeper", body, _JS),
            content_type="text/html",
            headers=_HEADERS,
        )

    async def post(self, request: web.Request, token: str) -> web.Response:
        storage = self._storage(request)
        if storage is None or storage.show_for_token(token) is None:
            return _not_found()
        try:
            form = await request.post()
        except Exception:  # noqa: BLE001
            form = {}
        choice = form.get("choice")
        if choice not in ("a", "b"):
            return web.Response(
                text=_page("Limelight", "<h1>Pick a color</h1><p>Go back and choose one.</p>"),
                status=400,
                content_type="text/html",
                headers=_HEADERS,
            )
        if not await storage.async_seal_with_token(token, choice):
            return _not_found()
        body = "<h1>Sealed.</h1><p>You can close this page.</p>"
        return web.Response(
            text=_page("Limelight", body), content_type="text/html", headers=_HEADERS
        )
