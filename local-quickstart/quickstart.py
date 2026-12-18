"""Install the optional Apple Silicon runtime and start the local workbench."""
from pathlib import Path
import argparse
import hashlib
import json
import os
import platform
import subprocess
import sys

HERE = Path(__file__).resolve().parent
STATE = Path.home() / ".transcript-review-local"
LAST = STATE / "mlx-folder.txt"
FILES = {
    "moss_transcribe_diarize": ("moss", "tokenizer.json", "preprocessor_config.json"),
    "fireredasr2": ("fire", "cmvn.json", "dict.txt", "train_bpe1000.model"),
    "qwen3_asr": ("qwen", "vocab.json", "merges.txt", "preprocessor_config.json"),
}
NAMES = {"moss":"MOSS", "fire":"FireRed", "qwen":"Qwen3-ASR"}


def discover(folder):
    """Inspect only this directory and its direct children. Never import model code."""
    found = {}
    for path in [folder, *sorted(folder.iterdir())]:
        config = path / "config.json"
        if not config.is_file():
            continue
        try:
            data = json.loads(config.read_text(encoding="utf-8"))
            kind = data.get("model_type") if isinstance(data, dict) else None
        except (ValueError, OSError):
            continue
        if kind not in FILES:
            continue
        key, *files = FILES[kind]
        missing = [f for f in files if not (path / f).is_file() or not (path / f).stat().st_size]
        weights = path / "model.safetensors"
        if not weights.is_file() or weights.stat().st_size < 1024**2:
            missing.append("model.safetensors")
        if missing:
            print(NAMES[key], "未启用，请补齐完整的 MLX 模型目录。缺少", ", ".join(missing))
            continue
        if key in found:
            raise ValueError(f"检测到多份 {NAMES[key]}，请仅保留一个版本在所选目录内。")
        found[key] = str(path.resolve())
    if not found:
        raise ValueError("没有找到可用的 MLX 模型，请选择完整的模型目录或它们的上一级文件夹。")
    return found


def choose(force=False):
    bundled = HERE.parent / "models"
    folder = Path(LAST.read_text(encoding="utf-8")) if LAST.is_file() else bundled
    if not folder.is_dir():
        folder = bundled
    if force or not folder.is_dir():
        print("选择模型总文件夹，可以包含一种或多种模型。")
        result = subprocess.run(["/usr/bin/osascript", "-e",
            'POSIX path of (choose folder with prompt "选择含有 MOSS、FireRed 或 Qwen3-ASR 的模型总文件夹")'],
            text=True, capture_output=True)
        if result.returncode:
            raise SystemExit("没有选择模型。")
        folder = Path(result.stdout.rstrip("\n"))
    return folder.resolve()


def prepare():
    req = HERE / "requirements.txt"
    stamp = hashlib.sha256(req.read_bytes()).hexdigest()[:10]
    env = STATE / f"mlx-py{sys.version_info.minor}-{stamp}"
    exe = env / "bin/python"
    check = [str(exe), "-I", "-B", "-c",
             "import imageio_ffmpeg,webrtcvad,mlx.core,mlx_audio.stt.models.fireredasr2,"
             "mlx_audio.stt.models.moss_transcribe_diarize,mlx_audio.stt.models.qwen3_asr;"
             "imageio_ffmpeg.get_ffmpeg_exe()"]
    if exe.is_file() and subprocess.run(check, stderr=subprocess.DEVNULL).returncode == 0:
        return exe
    print("首次使用将联网安装 MLX、语音识别依赖和 FFmpeg。使用独立环境，不下载模型。")
    if input("按回车安装，输入 n 退出：").strip().lower() not in ("", "y"):
        raise SystemExit(0)
    subprocess.run([sys.executable, "-I", "-m", "venv", str(env)], check=True)
    subprocess.run([str(exe), "-I", "-m", "pip", "install", "--disable-pip-version-check",
                    "--prefer-binary", "-r", str(req)], check=True)
    subprocess.run(check, check=True)
    return exe


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", type=Path)
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--choose", action="store_true")
    args = parser.parse_args()
    if sys.platform != "darwin" or platform.machine() != "arm64":
        sys.exit("这些 MLX 权重需要 Apple 芯片 Mac。其他设备请使用工作台的模型接入功能。")
    folder = args.models.expanduser().resolve() if args.models else choose(args.choose)
    models = discover(folder)
    print("检测到", "、".join(NAMES[k] for k in models))
    if args.check:
        return
    STATE.mkdir(mode=0o700, parents=True, exist_ok=True)
    env = prepare()
    LAST.write_text(str(folder), encoding="utf-8")
    command = [str(env), "-I", "-B", str(HERE / "local_server.py"), str(folder)]
    if args.no_browser:
        command.append("--no-browser")
    os.execv(str(env), command)


if __name__ == "__main__":
    os.umask(0o077)
    try:
        main()
    except KeyboardInterrupt:
        sys.exit("已停止。")
    except subprocess.CalledProcessError:
        sys.exit("环境安装失败。请检查网络、磁盘空间、Python 版本及上面的安装提示。")
    except (ValueError, OSError) as exc:
        sys.exit(f"本次未完成。{exc}")
