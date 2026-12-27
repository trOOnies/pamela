"""The security headers of Pamela's responses: they keep the app from being framed, sniffed or
embedded, and its pages carry a Content-Security-Policy that only runs Pamela's own scripts.

Which requests are answered at all is up to ``security``.
"""

from __future__ import annotations

import base64
import hashlib
import re

# Every response.
HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    # A local app has nothing to tell the sites it links to (Open Food Facts…).
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}

# Inline scripts as written in Pamela's own pages (no attributes); external ones load
# from 'self'.
_INLINE_SCRIPT = re.compile(r"<script>(.*?)</script>", re.S)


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
