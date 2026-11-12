"""Dev server: like `python3 -m http.server`, but tells the browser never to
cache, so edits always show up on reload. (The plain server sends no cache
headers, and browsers then guess, sometimes serving stale JavaScript.)

Usage, from the project root:  python3 tools/serve.py [port]
"""
import functools
import http.server
import sys
from pathlib import Path


class NoCacheHandler(http.server.SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        super().end_headers()


if __name__ == "__main__":
    port = int(sys.argv[1]) if len(sys.argv) > 1 else 5173
    root = Path(__file__).resolve().parent.parent
    handler = functools.partial(NoCacheHandler, directory=str(root))
    with http.server.ThreadingHTTPServer(("", port), handler) as httpd:
        print(f"Serving {root} at http://localhost:{port}/ (no-cache)")
        httpd.serve_forever()
