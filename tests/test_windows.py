"""No weights required. Check the Windows MOSS launcher and transcript contract."""
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

HERE = Path(__file__).resolve().parents[1] / "local-quickstart"
sys.path.insert(0, str(HERE))


class WindowsMoss(unittest.TestCase):
    def test_setup_plan_is_independent_and_reusable(self):
        import win_start
        with tempfile.TemporaryDirectory() as d, patch.object(win_start, 'STATE', Path(d)), \
                patch('builtins.input', return_value=''), patch('subprocess.run') as run:
            cpu = win_start.prepare("cpu")
            commands = [call.args[0] for call in run.call_args_list]
            self.assertIn('venv', commands[0])
            self.assertEqual(str(cpu.parents[1]),commands[0][-1])
            self.assertEqual(str(cpu),commands[1][0])
            self.assertIn('--only-binary=:all:',commands[1])
            self.assertTrue(commands[1][-1].endswith('requirements-windows.txt'))
            self.assertEqual(len(commands),3)
            cpu.parent.mkdir(parents=True)
            cpu.touch()
            run.reset_mock()
            run.return_value.returncode = 0
            with patch('builtins.input',side_effect=AssertionError("unexpected reinstall")):
                self.assertEqual(cpu,win_start.prepare("cpu"))
            self.assertEqual(run.call_count,1)
            run.reset_mock()
            gpu = win_start.prepare("cuda")
            self.assertNotEqual(cpu,gpu)
            self.assertIn("https://download.pytorch.org/whl/cu128",run.call_args_list[1].args[0])
            self.assertIn("torch.cuda.is_available",run.call_args_list[-1].args[0][-1])

    def test_missing_tk_falls_back_to_a_typed_path(self):
        import win_start, types
        class MissingTk(Exception):
            pass
        def broken():
            raise MissingTk
        module = types.SimpleNamespace(Tk=broken, filedialog=None, TclError=MissingTk)
        with patch.dict(sys.modules, {'tkinter':module}), patch('builtins.input',return_value='"模型 1"'):
            self.assertEqual(win_start.choose(True),Path('模型 1').resolve())

    def test_missing_or_partial_weights_rejected_before_install(self):
        import windows_moss as m
        with tempfile.TemporaryDirectory() as d:
            path=Path(d)
            with self.assertRaisesRegex(m.ModelProblem,'缺少'):
                m.check_folder(path)
            for name in [m.WEIGHTS,*m.PINNED]:
                (path/name).touch()
            with self.assertRaisesRegex(m.ModelProblem,'权重不完整'):
                m.check_folder(path)

    def test_launcher_rejects_apple_folder_before_setup(self):
        with tempfile.TemporaryDirectory() as d:
            folder = Path(d) / "演示 模型"
            folder.mkdir()
            (folder / "config.json").write_text('{"model_type":"moss_transcribe_diarize"}')
            (folder / "model.safetensors").write_bytes(b"not-a-real-model")
            reply = subprocess.run([sys.executable, "-B", "-I", "-X", "utf8",
                                    str(HERE / "win_start.py"), "--check", "--models", str(folder)],
                                   capture_output=True, timeout=15, encoding="utf-8")
            self.assertNotEqual(reply.returncode, 0)
            self.assertIn("MLX", reply.stderr + reply.stdout)

    def test_moss_segment_offsets_overlap_and_invalid_results(self):
        from windows_moss import parse_segments
        rows, warnings = parse_segments("[0.00][S01]你好。[1.60]\n[1.30][S02]嗯。[2.10]",
                                        offset=600, duration=2.05, part=2)
        self.assertEqual(rows, [
            {"start":600.0,"end":601.6,"text":"你好。","sp":"02/S01"},
            {"start":601.3,"end":602.05,"text":"嗯。","sp":"02/S02"}])
        self.assertFalse(warnings)
        rows, warnings = parse_segments("bad [0.4][S01]演示[2.0][3][S02]错[1]", 0, 2)
        self.assertEqual(rows, [{"start":0.4,"end":2.0,"text":"演示","sp":"S01"}])
        self.assertTrue(warnings)
        self.assertEqual(parse_segments("无时间信息", 0, 5)[0], [])

