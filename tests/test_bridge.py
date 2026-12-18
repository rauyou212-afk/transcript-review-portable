"""Run the actual launcher against a local fictional provider. No keys or real audio."""
import base64
import email.policy
from email.parser import BytesParser
from http.client import HTTPConnection
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import pathlib
import subprocess
import sys
import threading
import unittest
from urllib.parse import urlsplit

ROOT = pathlib.Path(__file__).resolve().parents[1]
FAKE_KEY = "fictional-key-xyz"


class Provider(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        raw = self.rfile.read(int(self.headers['Content-Length']))
        self.server.requests.append((self.path, self.headers, raw))
        data = json.dumps(self.server.result).encode()
        self.send_response(self.server.code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)


class Bridge(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.model = ThreadingHTTPServer(("127.0.0.1", 0), Provider)
        cls.addClassCleanup(cls.model.server_close)
        threading.Thread(target=cls.model.serve_forever, daemon=True).start()
        cls.addClassCleanup(cls.model.shutdown)
        cls.endpoint = f"http://127.0.0.1:{cls.model.server_port}/v1"
        cls.app = subprocess.Popen(
            [sys.executable, "-B", str(ROOT / "start.py"), "--no-browser"],
            stdout=subprocess.PIPE, text=True, cwd=ROOT.parent)
        cls.addClassCleanup(cls.app.stdout.close)
        cls.addClassCleanup(cls.app.wait, 5)
        cls.addClassCleanup(cls.app.terminate)
        url = urlsplit(cls.app.stdout.readline().strip())
        if url.hostname != "127.0.0.1" or not url.fragment:
            raise RuntimeError("launcher did not provide a private loopback URL")
        cls.port = url.port
        cls.auth = {"X-Review-Key": url.fragment, "Origin": "http://" + url.netloc}

    def setUp(self):
        self.model.requests = []
        self.model.code = 200
        self.config = {"kind": "audio", "url": self.endpoint + "/audio/transcriptions",
                       "model": "demo-speech", "format": "verbose_json", "extension": "wav"}

    def request(self, data=b"fixture", **changes):
        config = base64.b64encode(json.dumps(self.config).encode()).decode()
        headers = {**self.auth, "X-Profile": config, "X-Model-Key": FAKE_KEY,
                   "X-Request-Id": "e" * 32, **changes}
        client = HTTPConnection("127.0.0.1", self.port, timeout=5)
        try:
            client.request("POST", "/api/run", data, headers)
            reply = client.getresponse()
            return reply.status, json.loads(reply.read())
        finally:
            client.close()

    def test_audio_uses_supplied_endpoint_and_retains_speaker_times(self):
        self.model.result = {"segments": [{"start": 0, "end": 1.5, "speaker": "A", "text": "虚构字幕"}]}
        status, result = self.request(b"fake audio bytes")
        self.assertEqual(status, 200, result)
        self.assertEqual(result["segments"], self.model.result["segments"])
        (path, headers, data), = self.model.requests
        self.assertEqual(path, "/v1/audio/transcriptions")
        self.assertEqual(headers["Authorization"], "Bearer " + FAKE_KEY)
        self.assertIsNone(headers["X-Review-Key"])
        msg = BytesParser(policy=email.policy.default).parsebytes(
            ("Content-Type: " + headers["Content-Type"] + "\r\n\r\n").encode() + data)
        parts = {p.get_param("name", header="content-disposition"): p for p in msg.iter_parts()}
        self.assertEqual(parts["model"].get_content(), "demo-speech")
        self.assertEqual(parts["response_format"].get_content(), "verbose_json")
        self.assertEqual(parts["file"].get_filename(), "audio.wav")
        self.assertEqual(parts["file"].get_payload(decode=True), b"fake audio bytes")

    def test_text_sends_only_confirmed_user_text_and_fixed_instructions(self):
        self.config = {"kind": "text", "model": "my-chat", "url": self.endpoint + "/chat/completions"}
        self.model.result = {"choices": [{"message": {"content": "请核对第三句。"}}],
                             "metadata": {"ignore": "private"}}
        status, result = self.request("仅此一行".encode())
        self.assertEqual((status, result), (200, {"answer": "请核对第三句。"}))
        (path, headers, data), = self.model.requests
        self.assertEqual(path, "/v1/chat/completions")
        self.assertEqual(headers["Authorization"], "Bearer " + FAKE_KEY)
        payload = json.loads(data)
        self.assertEqual(payload["model"], "my-chat")
        system, user = payload["messages"]
        self.assertEqual(system["role"], "system")
        self.assertEqual(user, {"role": "user", "content": "仅此一行"})

    def test_refuse_wrong_session_or_site_before_contact(self):
        self.model.result = {"text": "no"}
        for changes in ({"Origin": "https://unrelated.invalid"}, {"Host": "example.invalid"},
                        {"X-Review-Key": "wrong"}, {"Sec-Fetch-Site": "cross-site"}):
            status, _ = self.request(**changes)
            self.assertEqual(status, 403)
        self.assertFalse(self.model.requests)

    def test_no_credentials_or_raw_content_in_errors(self):
        self.model.result = {"message": FAKE_KEY, "secret": "private-text"}
        for code in (301, 401, 403, 413, 422, 429, 500):
            self.model.code = code
            status, data = self.request()
            self.assertGreaterEqual(status, 400)
            self.assertIn(str(code), data["error"])
            self.assertNotIn(FAKE_KEY, str(data))
            self.assertNotIn("private-text", str(data))
        self.assertEqual(len(self.model.requests), 7)

    def test_reject_unsafe_addresses_before_contact(self):
        self.model.result = {}
        for url in (self.endpoint + "?key=oops", self.endpoint + "#secret",
                    self.endpoint.replace("://", "://user:password@"),
                    "file:///private", "http://non-local.invalid/models"):
            self.config["url"] = url
            self.assertEqual(self.request()[0], 400)
        self.assertFalse(self.model.requests)

    def test_speaker_mode_omits_prompt_and_sends_chunking(self):
        self.model.result = {"segments": [{"start": 0, "end": 2, "speaker": "speaker_A", "text": "演示"}]}
        self.config["format"] = "diarized_json"
        status, _ = self.request(**{"X-Model-Key": ""})
        self.assertEqual(status, 200)
        (_, headers, body), = self.model.requests
        self.assertIsNone(headers["Authorization"])
        self.assertIn(b'name="chunking_strategy"\r\n\r\nauto', body)
        self.assertNotIn(b'name="prompt"', body)
        self.config["prompt"] = "should not be sent"
        self.assertEqual(self.request()[0], 400)
        self.assertEqual(len(self.model.requests), 1)

    def test_declared_prompt_and_response_formats(self):
        self.config.update(prompt="示例", format="auto")
        self.model.result = {"text": "整段话"}
        status, result = self.request()
        self.assertEqual(status, 200)
        self.assertEqual(result, {"text": "整段话"})
        (_, _, body), = self.model.requests
        self.assertIn("示例".encode(), body)
        self.assertNotIn(b'name="response_format"', body)

    def test_text_length_is_limited_before_contact(self):
        self.config["kind"] = "text"
        self.model.result = {}
        for data in (b" ", b"x" * 10001, b"x" * 40001):
            self.assertEqual(self.request(data)[0], 400)
        self.assertFalse(self.model.requests)
