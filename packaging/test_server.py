"""Run with: python3 -m unittest discover -s packaging -p 'test_server.py'."""

from http.client import HTTPConnection
from pathlib import Path
import tempfile
import threading
import unittest

from server import make_server


class LocalServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(prefix=".server-test-", dir=Path(__file__).parent)
        cls.fixture = Path(cls.temporary.name)
        cls.app = cls.fixture / "app"
        cls.app.mkdir()
        (cls.app / "index.html").write_text("<h1>Local mirror</h1>", encoding="utf-8")
        (cls.app / "runtime.wasm").write_bytes(b"\x00asm")
        (cls.app / "empty").mkdir()
        (cls.fixture / "private.txt").write_text("outside app", encoding="utf-8")
        (cls.app / "escape.txt").symlink_to(cls.fixture.resolve() / "private.txt")
        cls.server = make_server(cls.app, 0)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)
        cls.temporary.cleanup()

    def request(self, method, path, headers=None, body=None):
        connection = HTTPConnection("127.0.0.1", self.port, timeout=3)
        try:
            connection.request(method, path, body=body, headers=headers or {})
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def test_loopback_only_and_index(self):
        self.assertEqual(self.server.server_address[0], "127.0.0.1")
        status, headers, body = self.request("GET", "/")
        self.assertEqual(status, 200)
        self.assertEqual(body, b"<h1>Local mirror</h1>")
        self.assertEqual(headers["Permissions-Policy"], "microphone=(), camera=(self)")

    def test_head_and_wasm_mime(self):
        status, headers, body = self.request("HEAD", "/runtime.wasm")
        self.assertEqual(status, 200)
        self.assertEqual(headers["Content-Type"], "application/wasm")
        self.assertEqual(headers["Content-Length"], "4")
        self.assertEqual(body, b"")

    def test_traversal_is_rejected(self):
        for path in ["/../private.txt", "/%2e%2e/private.txt", "/%2e%2e%2fprivate.txt", "/%5c..%5cprivate.txt"]:
            with self.subTest(path=path):
                status, _, body = self.request("GET", path)
                self.assertEqual(status, 403)
                self.assertNotIn(b"outside app", body)

    def test_symlinks_cannot_escape(self):
        self.assertEqual(self.request("GET", "/escape.txt")[0], 403)

    def test_no_directory_listing_or_missing_file_disclosure(self):
        self.assertEqual(self.request("GET", "/empty/")[0], 404)
        self.assertEqual(self.request("GET", "/missing.txt")[0], 404)

    def test_other_hosts_are_rejected(self):
        self.assertEqual(self.request("GET", "/", {"Host": "unrelated.example"})[0], 403)

    def test_no_upload_methods(self):
        for method in ["POST", "PUT", "PATCH", "DELETE"]:
            with self.subTest(method=method):
                status, headers, _ = self.request(method, "/new.txt", body=b"must not be saved")
                self.assertEqual(status, 405)
                self.assertEqual(headers["Allow"], "GET, HEAD")
        self.assertFalse((self.app / "new.txt").exists())


if __name__ == "__main__":
    unittest.main()
