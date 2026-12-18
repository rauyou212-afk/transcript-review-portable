"""Session-only extension of the portable, authenticated loopback bridge."""
from pathlib import Path
import argparse
import base64
import json
import os
import re
import shutil
import sys
import threading
import time
import webbrowser

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]
import start
import runtime
from quickstart import discover


class Task(runtime.Job):
    def stop(self):
        self.cancel.set()


class Handler(start.Handler):
    def do_GET(self):
        if self.path not in ("/", "/api/local-status"):
            return super().do_GET()
        if not self.valid():
            return self.send(403, {"error":"请重新打开本机启动器。"})
        if self.path == "/":
            return self.send(200, self.server.page)
        request_id = self.headers.get("X-Request-Id", "")
        if not re.fullmatch("[0-9a-f]{32}", request_id):
            return self.send(400, {"error":"缺少有效的任务编号。"})
        with self.server.lock:
            task = self.server.task
            if not task or task.id != request_id:
                return self.send(404, {"error":"任务已结束或已变化。请勿在多个窗口同时转写。"})
            state = task.snapshot()
            if state["status"] != "running":
                self.server.task = None
        return self.send(200, state)

    def do_POST(self):
        if self.path != "/api/local-start":
            return super().do_POST()
        if not self.valid():
            return self.send(403, {"error":"请重新启动。"})
        server = self.server
        try:
            size = int(self.headers.get("Content-Length", 0))
            if not 0 < size <= runtime.MAX_BYTES or self.headers.get("Transfer-Encoding"):
                raise runtime.Stop("录音为空或超过 3 GB。")
            mode = self.headers.get("X-Mode", "")
            if mode not in server.available:
                raise runtime.Stop("当前目录没有该模型。")
            words = base64.b64decode(self.headers.get("X-Words",""), validate=True).decode()
            cfg = runtime.config(mode, self.headers.get("X-Duration"), words)
            cfg.update(models=server.models, ffmpeg=server.ffmpeg, torch_device=server.torch_device)
            with server.lock:
                if server.active or server.closing.is_set():
                    raise runtime.Stop("已有任务运行中，请稍后重试。")
                task = Task(cfg)
                task.id = os.urandom(16).hex()
                server.active = (task.id, task)
                server.task = task

            def run():
                try:
                    task.run()
                finally:
                    with server.lock:
                        server.active = None
                        server.last_use = time.monotonic()

            try:
                task.receive(self.rfile, size)
                threading.Thread(target=run, daemon=True).start()
            except Exception:
                task.finish("error","录音读取失败。")
                with server.lock:
                    server.active = server.task = None
                raise runtime.Stop("录音读取失败，请检查临时空间。") from None
            return self.send(202, {"id":task.id})
        except runtime.Stop as exc:
            return self.send(400, {"error":str(exc)})
        except (ValueError, UnicodeError):
            return self.send(400, {"error":"录音参数无效。"})


def serve(folder, no_browser=False, torch_device=None):
    models = {"moss": str(folder.resolve())} if torch_device else discover(folder)
    ffmpeg = None if torch_device else shutil.which("ffmpeg")
    if not ffmpeg:
        import imageio_ffmpeg
        ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    script = (HERE / "local.js").read_text(encoding="utf-8")
    html = start.PAGE.read_text(encoding="utf-8")
    if "function bridge(" not in html or "</body>" not in html:
        sys.exit("请使用配套的工作台 index.html。")
    with start.Local() as server:
        server.RequestHandlerClass = Handler
        server.models = models
        server.torch_device = torch_device
        server.ffmpeg = str(Path(ffmpeg).resolve(strict=True))
        server.available = list(models)
        if "moss" in models and "fire" in models:
            server.available.append("meeting")
        server.task = None
        script = script.replace("__LOCAL_MODES__", json.dumps(server.available))
        script = script.replace("__LOCAL_DEVICE__", json.dumps(torch_device or "mlx"))
        server.page = html.replace("</body>", "<script>\n"+script+"\n</script></body>").encode()
        url = server.origin + "/#" + server.key
        if no_browser or not webbrowser.open(url):
            print(url, flush=True)
        print("本机转写工作台已启动，请保留此窗口。退出请按 Control+C。", flush=True)
        try:
            while not server.closing.is_set():
                server.handle_request()
                if not server.active and time.monotonic() - server.last_use > 1800:
                    break
        except KeyboardInterrupt:
            pass
        finally:
            with server.lock:
                active = server.active
            if active:
                active[1].stop()
                if isinstance(active[1], Task):
                    active[1].done.wait(55)


if __name__ == "__main__":
    os.umask(0o077)
    parser = argparse.ArgumentParser()
    parser.add_argument("folder", type=Path)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--torch-device", choices=["cpu","cuda"])
    args = parser.parse_args()
    serve(args.folder, args.no_browser, args.torch_device)
