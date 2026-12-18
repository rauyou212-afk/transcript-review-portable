"""Optional private browser bridge for user-selected model endpoints."""
import argparse
import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import secrets
import threading
import time
import webbrowser

from src.providers import Call, MAX_AUDIO, Problem

PAGE = Path(__file__).resolve().with_name("index.html")


class Local(ThreadingHTTPServer):
    daemon_threads = True

    def __init__(self):
        super().__init__(("127.0.0.1", 0), Handler)
        self.origin = "http://127.0.0.1:" + str(self.server_port)
        self.key = secrets.token_urlsafe(32)
        self.lock = threading.Lock()
        self.active = None
        self.closing = threading.Event()
        self.timeout = 1
        self.last_use = time.monotonic()

    def handle_error(self, *args):
        pass  # Never print exception details, URLs or user data.


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def setup(self):
        super().setup()
        self.connection.settimeout(60)

    def send(self, status, data):
        html = isinstance(data, bytes)
        raw = data if html else json.dumps(data, ensure_ascii=False, allow_nan=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", ("text/html" if html else "application/json") + "; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("Content-Security-Policy", "default-src 'none'; script-src 'unsafe-inline'; "
                         "style-src 'unsafe-inline'; media-src blob:; connect-src 'self'; "
                         "img-src data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
        self.end_headers()
        self.wfile.write(raw)

    def valid(self):
        s = self.server
        if self.headers.get("Host") != s.origin[7:] or self.headers.get("Origin", s.origin) != s.origin:
            return False
        if self.headers.get("Sec-Fetch-Site", "same-origin") not in ("same-origin", "none"):
            return False
        if self.command == "GET" and self.path == "/":
            return True
        if not secrets.compare_digest(self.headers.get("X-Review-Key", "").encode(), s.key.encode()):
            return False
        s.last_use = time.monotonic()
        return True

    def do_GET(self):
        if not self.valid():
            return self.send(403, {"error": "请重新打开启动器。"})
        if self.path == "/":
            return self.send(200, PAGE.read_bytes())
        if self.path == "/api/health":
            return self.send(200, {"ready": True})
        return self.send(404, {})

    def do_POST(self):
        s = self.server
        if not self.valid():
            return self.send(403, {"error": "本机连接已失效，请重新启动。"})
        if self.path == "/api/close":
            s.closing.set()
            return self.send(200, {"closed": True})
        job = self.headers.get("X-Request-Id", "")
        if not re.fullmatch("[0-9a-f]{32}", job):
            return self.send(400, {"error": "无效的任务编号。"})
        if self.path == "/api/stop":
            with s.lock:
                if s.active and s.active[0] == job:
                    s.active[1].stop()
            return self.send(200, {"ok": True})
        if self.path != "/api/run":
            return self.send(404, {})
        try:
            raw = self.headers.get("X-Profile", "")
            if len(raw) > 16384 or self.headers.get("Transfer-Encoding"):
                raise Problem("配置过大或传输格式无效。")
            config = json.loads(base64.b64decode(raw, validate=True))
            size = int(self.headers.get("Content-Length", "0"))
            if not isinstance(config, dict) or not 0 < size <= MAX_AUDIO:
                raise Problem("输入为空或超过 3 GB。")
            call = Call(config, self.headers.get("X-Model-Key", ""))
            with s.lock:
                if s.active or s.closing.is_set():
                    raise Problem("当前还有任务在处理，请稍后再试。")
                s.active = (job, call)
            try:
                result = call.run(self.rfile, size)
            finally:
                with s.lock:
                    s.active = None
                    s.last_use = time.monotonic()
            return self.send(200, result)
        except Problem as exc:
            self.send(400, {"error": str(exc)})
        except (ValueError, TypeError, UnicodeError):
            self.send(400, {"error": "配置或返回格式有误，请核对。"})
        except Exception:
            self.send(502, {"error": "无法完成请求，请检查服务地址、证书、网络和超时设置。"})


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    if not PAGE.is_file():
        parser.error("Missing index.html. Run python src/build.py first.")
    with Local() as server:
        url = server.origin + "/#" + server.key
        if args.no_browser or not webbrowser.open(url):
            print(url, flush=True)
        if not args.no_browser:
            print("Keep this window open. Ctrl+C to exit. Do not share the session URL.", flush=True)
        try:
            while not server.closing.is_set():
                server.handle_request()
                if not server.active and time.monotonic() - server.last_use > 1800:
                    break
        except KeyboardInterrupt:
            pass
        finally:
            with server.lock:
                if server.active:
                    server.active[1].stop()


if __name__ == "__main__":
    main()
