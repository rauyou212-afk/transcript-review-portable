"""Create a redistributable ZIP using a reviewed file list, never a directory walk."""
from pathlib import Path
from tempfile import TemporaryDirectory
import zipfile

ROOT = Path(__file__).resolve().parents[1]
NAME = "transcript-review-portable"
FILES = tuple("""
.gitattributes .gitignore LICENSE README.md Start.cmd Start.command index.html start.py
docs/API.md docs/workbench.png
local-quickstart/NVIDIA.cmd local-quickstart/QuickStart.cmd local-quickstart/QuickStart.command
local-quickstart/README.md local-quickstart/SelectModels.cmd local-quickstart/SelectModels.command
local-quickstart/local.js local-quickstart/local_server.py local-quickstart/quickstart.py
local-quickstart/requirements-windows.txt local-quickstart/requirements.txt
local-quickstart/runtime.py local-quickstart/thermal.py local-quickstart/win_start.py
local-quickstart/windows_moss.py local-quickstart/worker.py
src/__init__.py src/actions.js src/app.js src/build.py src/connections.js src/core.js
src/demo.js src/keys.js src/page.html src/providers.py src/release.py src/review.js
src/storage.js src/style.css
tests/mac.mjs tests/portable.mjs tests/review.mjs tests/stage1-core.mjs tests/test_bridge.py
tests/test_release.py tests/test_windows.py tests/windows-ui.mjs
""".split())


def package(root, output):
    root = root.resolve()
    output.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=output.parent) as tmp:
        bundle = Path(tmp) / "bundle.zip"
        with zipfile.ZipFile(bundle, "w") as archive:
            for name in sorted(FILES):
                src = root / name
                if not src.is_file() or src.resolve() != src:
                    raise ValueError("Missing file or unexpected link: " + name)
                item = zipfile.ZipInfo(NAME + "/" + name)
                item.create_system = 3
                item.external_attr = (0o100755 if name.endswith(".command") else 0o100644) << 16
                archive.writestr(item, src.read_bytes(), compress_type=zipfile.ZIP_DEFLATED)
        bundle.replace(output)


if __name__ == "__main__":
    target = ROOT / "dist" / (NAME + ".zip")
    package(ROOT, target)
    print(target.name, len(FILES), "files")
