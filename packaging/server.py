#!/usr/bin/env python3
"""Serve only the bundled app on this Mac; no uploads, accounts or storage."""

from __future__ import annotations

import argparse
import errno
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import mimetypes
from pathlib import Path
import shutil
import sys
from urllib.parse import unquote, urlsplit
import webbrowser


def make_handler(app_root: Path):
    root = app_root.resolve()

    class LocalAppHandler(BaseHTTPRequestHandler):
        server_version = "ArticulatorMirror/0.1"
        sys_version = ""

        def log_message(self, _format, *args):
            # No request logs are written or retained.
            pass

        def end_headers(self):
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("Referrer-Policy", "no-referrer")
            self.send_header("Permissions-Policy", "microphone=(), camera=(self)")
            self.send_header("Cache-Control", "no-store")
            super().end_headers()

        def _send_file(self, send_body: bool):
            port = self.server.server_address[1]
            # Keep the server local even if an unrelated website points a DNS
            # name at loopback. The launcher opens this exact numeric origin.
            if self.headers.get("Host") != f"127.0.0.1:{port}":
                self.send_error(403, "Use the local address printed in Terminal")
                return
            try:
                url = urlsplit(self.path)
                if url.scheme or url.netloc or not url.path.startswith("/"):
                    self.send_error(400, "Invalid local path")
                    return
                path = unquote(url.path, errors="strict")
                parts = path.split("/")
                if "\x00" in path or "\\" in path or any(part == ".." for part in parts):
                    self.send_error(403, "Path unavailable")
                    return
                file_path = (root / path.lstrip("/")).resolve()
                file_path.relative_to(root)
                if file_path.is_dir():
                    file_path = (file_path / "index.html").resolve()
                    file_path.relative_to(root)
            except (ValueError, UnicodeError, OSError):
                self.send_error(403, "Path unavailable")
                return

            if not file_path.is_file():
                self.send_error(404, "Bundled file not found")
                return
            try:
                with file_path.open("rb") as resource:
                    content_type = {
                        ".wasm": "application/wasm",
                        ".js": "text/javascript; charset=utf-8",
                        ".mjs": "text/javascript; charset=utf-8",
                        ".task": "application/octet-stream",
                    }.get(file_path.suffix.lower())
                    if content_type is None:
                        content_type = mimetypes.guess_type(str(file_path))[0] or "application/octet-stream"
                    self.send_response(200)
                    self.send_header("Content-Type", content_type)
                    self.send_header("Content-Length", str(file_path.stat().st_size))
                    self.end_headers()
                    if send_body:
                        shutil.copyfileobj(resource, self.wfile)
            except (BrokenPipeError, ConnectionResetError):
                pass
            except OSError:
                # Avoid exposing local paths in error responses.
                self.close_connection = True

        def do_GET(self):
            self._send_file(True)

        def do_HEAD(self):
            self._send_file(False)

        def _reject_write(self):
            self.send_response(405)
            self.send_header("Allow", "GET, HEAD")
            self.send_header("Content-Length", "0")
            self.end_headers()
            self.close_connection = True

        do_POST = _reject_write
        do_PUT = _reject_write
        do_PATCH = _reject_write
        do_DELETE = _reject_write

    return LocalAppHandler


def make_server(app_root: Path, port: int) -> ThreadingHTTPServer:
    """Port zero asks the OS for an available port. Never bind to all interfaces."""
    return ThreadingHTTPServer(("127.0.0.1", port), make_handler(app_root))


def main() -> int:
    if sys.version_info < (3, 9):
        print("Python 3.9 or newer is required. See README.md for setup.", file=sys.stderr)
        return 1
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8765, help="Preferred local port; 0 selects an available port")
    parser.add_argument("--no-browser", action="store_true", help="Print the address without opening a browser")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("port must be between 0 and 65535")

    app_root = Path(__file__).resolve().parent / "app"
    if not (app_root / "index.html").is_file():
        print("The bundled app/index.html is missing. Keep server.py beside the complete app folder.", file=sys.stderr)
        return 1
    try:
        try:
            server = make_server(app_root, args.port)
        except OSError as error:
            if error.errno != errno.EADDRINUSE or args.port == 0:
                raise
            server = make_server(app_root, 0)
    except OSError as error:
        print(f"Unable to start the local mirror server: {error.strerror or 'network error'}", file=sys.stderr)
        return 1

    with server:
        address = f"http://127.0.0.1:{server.server_address[1]}/"
        print("\nArticulator Mirror is ready.", flush=True)
        print(address, flush=True)
        print("Keep this Terminal window open while using the mirror.", flush=True)
        print("Press Stop in the app to release the camera. Press Control-C here to close the server.\n", flush=True)
        if not args.no_browser:
            try:
                if not webbrowser.open(address, new=2):
                    print("Open the address above in your browser.", flush=True)
            except webbrowser.Error:
                print("Open the address above in your browser.", flush=True)
        try:
            server.serve_forever(poll_interval=0.2)
        except KeyboardInterrupt:
            print("\nLocal server closed. Close the mirror tab if it is still open.", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
