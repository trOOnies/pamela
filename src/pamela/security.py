"""Defenses against other web pages open in the same browser.

Pamela has no login: it trusts whoever can reach it, which should only be you, on this
machine. A page from anywhere else can still make your browser send requests here, so:

- the ``Host`` header must name this machine (``localhost``, ``127.0.0.1``, ``::1``, or a
  name you allowed): DNS rebinding points an attacker's own domain at 127.0.0.1 to read
  and change your data, and that domain is what its requests carry as their host;
- requests that another site starts (a form, an image, a script's fetch) are refused, by
  their ``Sec-Fetch-*`` headers or, without those, their ``Origin``; following a plain link
  here still works;
- responses carry headers that keep the app from being framed, sniffed or embedded, and
  pages a Content-Security-Policy that only runs Pamela's own scripts.
"""

from __future__ import annotations

import base64
import hashlib
import re
from collections.abc import Iterable
from urllib.parse import urlsplit

# Always allowed as the Host: names that only ever mean this machine.
LOCAL_HOSTS = ("localhost", "127.0.0.1", "::1")
# Binding to these means "every network interface": not a name to allow.
WILDCARD_BINDS = ("", "0.0.0.0", "::")

# Every response.
HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    # A local app has nothing to tell the sites it links to (Open Food Facts…). Not
    # "no-referrer": Pamela's own forms (Exit) would then carry "Origin: null".
    "Referrer-Policy": "same-origin",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}

# The policy of every response without one of its own (see content_security_policy).
NO_FRAMES = "frame-ancestors 'none'"

# Inline scripts as written in Pamela's own pages (no attributes); external ones load
# from 'self'.
_INLINE_SCRIPT = re.compile(r"<script>(.*?)</script>", re.S)


def host_allowed(host_header: str, allowed: Iterable[str]) -> bool:
    """Whether a ``Host`` header (with or without a port) names an allowed host."""
    try:
        name = urlsplit("//" + host_header).hostname
    except ValueError:  # e.g. a malformed IPv6 literal
        return False
    if not name:
        return False
    allowed = {h.lower().strip("[]") for h in allowed}
    return "*" in allowed or name in allowed


def cross_site_refused(method: str, headers) -> bool:
    """Whether another site started this request (Fetch Metadata, else ``Origin``).

    Allowed: Pamela's own pages (``same-origin``), what you open yourself (``none``: the
    address bar, a bookmark), and plain links from elsewhere (a GET navigation to a
    document). Refused: anything else another site makes the browser send, including
    other ports of localhost, which count as the ``same-site``.

    Browsers only send those headers to this computer's own names or over HTTPS. At another
    address (with ``--host``), a change must come from Pamela's own ``Origin``. Tools like
    curl send neither, and are let through."""
    site = headers.get("sec-fetch-site")
    if site is None:
        origin = headers.get("origin")
        if origin is None or method in ("GET", "HEAD", "OPTIONS"):
            return False
        try:
            return urlsplit(origin).netloc.lower() != headers.get("host", "").lower()
        except ValueError:  # e.g. a malformed IPv6 literal
            return True
    if site in ("same-origin", "none"):
        return False
    return not (
        method in ("GET", "HEAD")
        and headers.get("sec-fetch-mode") == "navigate"
        and headers.get("sec-fetch-dest") == "document"
    )


def script_hashes(page: str) -> list[str]:
    """CSP sources for the inline scripts of a page template. Hash the template as
    shipped, never a page with values filled in: what's filled in is never trusted."""
    return [
        "'sha256-" + base64.b64encode(hashlib.sha256(s.encode()).digest()).decode() + "'"
        for s in _INLINE_SCRIPT.findall(page)
    ]


def content_security_policy(page: str) -> str:
    """The CSP for one of Pamela's pages: scripts only from Pamela itself (and the page's
    own inline ones, by hash), requests only to Pamela, no plugins, no <base>, no
    framing, forms only sent back here. Inline styles stay allowed: the pages set
    ``style`` attributes (meter widths, chart colors)."""
    return "; ".join(
        [
            "default-src 'self'",
            " ".join(["script-src 'self'", *script_hashes(page)]),
            "style-src 'self' 'unsafe-inline'",
            "img-src 'self' data:",
            "connect-src 'self'",
            "object-src 'none'",
            "base-uri 'none'",
            "frame-ancestors 'none'",
            "form-action 'self'",
        ]
    )
