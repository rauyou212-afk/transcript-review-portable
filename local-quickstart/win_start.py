"""Windows x64 launcher. Does not download model weights or modify system Python."""
import argparse
import hashlib
import os
from pathlib import Path
import platform
import subprocess
import sys

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from windows_moss import check_folder

STATE = Path.home() / ".transcript-review-local"
LAST = STATE / "windows-moss.txt"


def choose(force):
    if not force and LAST.is_file():
        old = Path(LAST.read_text(encoding="utf-8"))
        if old.is_dir() and old.is_absolute():
            return old
    print("选择已下载的原版 MOSS 模型目录，文件夹里应有 config.json。", flush=True)
    path = None
    try:
        import tkinter
        from tkinter import filedialog
        try:
            root = tkinter.Tk()
            try:
                root.withdraw()
                path = filedialog.askdirectory(title="选择原版 MOSS-Transcribe-Diarize 目录", parent=root)
            finally:
                root.destroy()
        except tkinter.TclError:
            pass
    except (ImportError, RuntimeError, OSError):
        pass
    if path is None:
        path = input("将模型文件夹拖到此处，按回车确认\n").strip().strip('"')
    if not path:
        raise SystemExit(0)
    return Path(path).resolve()


def prepare(device):
    req = HERE / "requirements-windows.txt"
    stamp = hashlib.sha256(req.read_bytes()).hexdigest()[:10]
    env = STATE / f"moss-{device}-py{sys.version_info.minor}-{stamp}"
    exe = env / "Scripts" / "python.exe"
    smoke = ("import torch,transformers,imageio_ffmpeg,scipy;"
             "from transformers import AutoModelForCausalLM,AutoProcessor;"
             "from transformers.models.whisper.modeling_whisper import WhisperEncoder;"
             "from transformers.models.qwen3.modeling_qwen3 import Qwen3Model;"
             "imageio_ffmpeg.get_ffmpeg_exe();"
             "assert torch.__version__.split('+')[0]=='2.10.0' and transformers.__version__=='5.26.0'")
    if device == "cuda":
        smoke += ";assert torch.cuda.is_available(), 'No compatible NVIDIA driver/device'"
    check = [str(exe), "-I", "-B", "-c", smoke]
    if exe.is_file() and subprocess.run(check, stderr=subprocess.DEVNULL).returncode == 0:
        return exe
    print("将联网安装 PyTorch、音频处理等依赖。使用独立环境，不会下载模型。")
    if device == "cuda":
        print("选择了 NVIDIA 加速版。下载量较大，需要兼容 CUDA 12.8 的显卡驱动。")
    if input("按回车安装，输入 n 退出。\n").strip().lower() not in ("", "y"):
        raise SystemExit(0)
    subprocess.run([sys.executable, "-I", "-m", "venv", str(env)], check=True)
    pip = [str(exe), "-I", "-m", "pip", "install", "--disable-pip-version-check", "--only-binary=:all:"]
    if device == "cuda":
        subprocess.run(pip + ["torch==2.10.0+cu128", "--index-url",
                              "https://download.pytorch.org/whl/cu128"], check=True)
    subprocess.run(pip + ["-r", str(req)], check=True)
    subprocess.run(check, check=True)
    return exe


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--models", type=Path)
    parser.add_argument("--device", choices=("cpu", "cuda"), default="cpu")
    parser.add_argument("--choose", action="store_true")
    parser.add_argument("--check", action="store_true")
    parser.add_argument("--no-browser", action="store_true")
    args = parser.parse_args()
    if not args.check and (sys.platform != "win32" or platform.machine().upper() not in ("AMD64", "X86_64")
                           or sys.maxsize <= 2**32 or not (3, 11) <= sys.version_info[:2] <= (3, 13)):
        sys.exit("需要 Windows x64 和 64 位 Python 3.11 至 3.13。")
    folder = args.models.expanduser().resolve() if args.models else choose(args.choose)
    print("正在检查模型目录、程序文件和权重完整性。", flush=True)
    check_folder(folder)
    if args.check:
        print("MOSS 模型目录校验通过。")
        return
    STATE.mkdir(exist_ok=True, parents=True)
    python = prepare(args.device)
    LAST.write_text(str(folder), encoding="utf-8")
    command = [str(python), "-I", "-B", "-X", "utf8", str(HERE / "local_server.py"),
               str(folder), "--torch-device", args.device]
    if args.no_browser:
        command.append("--no-browser")
    sys.exit(subprocess.call(command))


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        sys.exit("已停止。")
    except subprocess.CalledProcessError:
        sys.exit("安装或导入失败。请检查网络、磁盘空间、微软 VC++ x64 运行库和显卡驱动。可用 QuickStart.cmd 重试 CPU 版。")
    except (ValueError, OSError) as exc:
        sys.exit(f"本次未完成。{exc}\n要换目录请使用 SelectModels.cmd。")
