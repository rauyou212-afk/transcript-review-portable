"""The release is an explicit list, even if the working directory contains personal files."""
from pathlib import Path
import shutil
import tempfile
import unittest
import zipfile

from src import release


class Release(unittest.TestCase):
    def test_package_is_portable_and_excludes_local_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            copy = Path(tmp) / "项目 1"
            for name in release.FILES:
                (copy / name).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(release.ROOT / name, copy / name)
            for name in (".env", "personal.wav", "project.json", "local-quickstart/key.txt",
                         "src/other.py", "local-quickstart/model.safetensors"):
                (copy / name).write_text("fictional data", encoding="utf-8")
            out = Path(tmp) / "portable.zip"
            release.package(copy, out)
            with zipfile.ZipFile(out) as archive:
                self.assertIsNone(archive.testzip())
                entries = {x.filename.split("/", 1)[1]: x for x in archive.infolist()}
                self.assertEqual(set(entries), set(release.FILES))
                for name in ("index.html", "README.md", "LICENSE", "local-quickstart/QuickStart.cmd",
                             "local-quickstart/QuickStart.command", "local-quickstart/windows_moss.py"):
                    self.assertIn(name, entries)
                self.assertTrue(entries["Start.command"].external_attr >> 16 & 0o111)
                self.assertIn(b"\r\n", archive.read(entries["local-quickstart/QuickStart.cmd"]))
                for name, info in entries.items():
                    self.assertEqual(archive.read(info), (copy / name).read_bytes())
