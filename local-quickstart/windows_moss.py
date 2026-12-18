"""Original PyTorch MOSS only. Verify the selected snapshot before loading custom code."""
import hashlib
import math
import os
from pathlib import Path
import re
import shutil
import wave

REVISION = "10304d926740cf5a5cee05a268086e3265197910"
WEIGHTS = "model-00000-of-00001.safetensors"
WEIGHT_HASH = "9a0ceb4ab7330357db3ff583dba8d83625d5b733b00e1d55d6970e11b07026c4"
# SHA-256 of upstream code and loader configuration, after LF normalization.
PINNED = {
    "configuration_moss_transcribe_diarize.py": "b4d12b0f4609af69b61c2fe3aa5fbaf476af22278369e4540745bc47d1d37892",
    "modeling_moss_transcribe_diarize.py": "a01da90fe1f7cb88942b8c56f443e7b4ecd307ed4b4c356ac08d7503dd7422c1",
    "processing_moss_transcribe_diarize.py": "6f228d22d9379e2f6a6830b18ce7336b22da8267547e96e65545d871d7f48766",
    "config.json": "2b2b7a6e61334152bdd7ecf8a4da3073b4940a097e193d1d2b22093e77535234",
    "generation_config.json": "e53a4b3ce4f944230cf1ca8fed0c42f4ff0d8c1443eaf98b5315d987334dd9e4",
    "model.safetensors.index.json": "0345ac5d8f360abe4e9adadb5fecd38e7730052b75f64bb58182818b1544cc36",
    "preprocessor_config.json": "ba2e601484abc80f4cded977f9a4fd4a53175b7d35c2f2511f0cfc3a32ad2499",
    "processor_config.json": "a978c2dd54a65b576c3dae4b654fe9bcbac1184c6db2df0afb2c90fcdc872ae7",
    "tokenizer_config.json": "61d04c96104177240688396655ae3f7cf38ce2ea036db867a1d2b6883e27c3d5",
    "tokenizer.json": "bcf03774334462d6e34b5005cb11120a62275f146ee2953e68731ecdbce84fbb",
    "vocab.json": "ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910",
    "merges.txt": "8831e4f1a044471340f7c0a83d7bd71306a5b867e95fd870f74d0c5308a904d5",
    "special_tokens_map.json": "76862e765266b85aa9459767e33cbaf13970f327a0e88d1c65846c2ddd3a1ecd",
    "chat_template.jinja": "8641466a16b184ebaf7c4903391e607cfd532ab937e81a64120628ab79d827f4",
    "added_tokens.json": "c0284b582e14987fbd3d5a2cb2bd139084371ed9acbae488829a1c900833c680",
}


class ModelProblem(ValueError):
    pass


def check_folder(folder, destination=None):
    """Stage only verified inputs. Ignore any other code in the selected folder."""
    weights = folder / WEIGHTS
    if not weights.exists() and (folder / "model.safetensors").exists():
        raise ModelProblem("请使用 Windows 对应的原版 MOSS。Mac 的 MLX 权重不能用于这个入口。")
    missing = [name for name in [WEIGHTS, *PINNED] if not (folder / name).is_file()]
    if missing:
        raise ModelProblem("请选择完整原版 MOSS 目录。缺少 " + "、".join(missing[:4]))
    if weights.stat().st_size != 1817113576:
        raise ModelProblem("模型权重不完整或版本不符，请检查下载。")
    if destination:
        destination.mkdir()
    for name, expected in PINNED.items():
        path = folder / name
        if path.stat().st_size > 16 * 1024**2:
            raise ModelProblem("模型配套文件异常。" + name)
        data = path.read_bytes().replace(b"\r\n", b"\n")
        if hashlib.sha256(data).hexdigest() != expected:
            raise ModelProblem("模型配套文件版本不符，请下载说明中的固定版本。" + name)
        if destination:
            (destination / name).write_bytes(data)
    with weights.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != WEIGHT_HASH:
            raise ModelProblem("权重校验失败，请重新下载说明中的原版 MOSS。")
    if destination:
        try:
            os.link(weights.resolve(), destination / WEIGHTS)
        except OSError:
            # Cross-volume selections cannot use an NTFS hard link.
            shutil.copyfile(weights, destination / WEIGHTS)


SEGMENT = re.compile(r"\[(\d+(?:\.\d+)?)\]\s*\[(S\d+)\](.*?)\[(\d+(?:\.\d+)?)\]", re.S)


def parse_segments(raw, offset, duration, part=None):
    rows = []
    incomplete = bool(SEGMENT.sub("", raw).strip())
    for match in SEGMENT.finditer(raw):
        start, speaker, text, end = match.groups()
        a = round(offset + float(start), 3)
        b = round(offset + min(duration, float(end)), 3)
        if a >= b or not text.strip():
            incomplete = True
            continue
        rows.append(dict(start=a, end=b, sp=(f"{part:02d}/" if part else "") + speaker, text=text.strip()))
    warnings = []
    if incomplete or not rows:
        warnings.append(f"从 {offset:.1f} 秒开始的音频有未识别或不完整的发言，请回听。")
    return rows, warnings


def decode(model, processor, torch, device, audio, prompt, limit):
    messages = [{"role": "user", "content": [
        {"type": "audio", "audio": "local.wav"}, {"type": "text", "text": prompt}]}]
    rendered = processor.apply_chat_template(messages, tokenize=False, add_generation_prompt=True)
    inputs = processor(text=rendered, audio=[audio], return_tensors="pt")
    inputs = {key: value.to(device) for key, value in inputs.items()}
    with torch.inference_mode():
        output = model.generate(**inputs, max_new_tokens=limit, do_sample=False,
                                pad_token_id=processor.tokenizer.pad_token_id,
                                eos_token_id=processor.tokenizer.eos_token_id)
    generated = output[0, inputs["input_ids"].shape[-1]:]
    return processor.tokenizer.decode(generated, skip_special_tokens=True), len(generated) >= limit


def transcribe(cfg, job, blocks, status):
    import numpy as np
    import torch
    from transformers import AutoModelForCausalLM, AutoProcessor

    status("正在核对 MOSS 文件")
    folder = job / "official_moss"
    check_folder(Path(cfg["models"]["moss"]), folder)
    device = cfg["torch_device"]
    if device == "cuda" and not torch.cuda.is_available():
        raise ModelProblem("无法使用 NVIDIA 加速，请改用 CPU 入口。")
    dtype = torch.float32
    if device == "cuda":
        dtype = torch.bfloat16 if torch.cuda.is_bf16_supported() else torch.float16
    status("正在加载原版 MOSS · " + device.upper())
    # Loading remote code is limited to the verified, locally staged snapshot.
    common = dict(local_files_only=True, trust_remote_code=True)
    processor = AutoProcessor.from_pretrained(str(folder), **common)
    model = AutoModelForCausalLM.from_pretrained(str(folder), **common, use_safetensors=True,
                                                dtype=dtype, attn_implementation="sdpa").to(device).eval()
    prompt = ("请按发言段转写录音。每段先写秒数和说话人编号，如 [0.00][S01]，"
              "接着写原话，最后写结束秒数，如 [2.50]。保留所有说话人的发言。")
    if cfg.get("terms"):
        prompt += " 热词提示：" + cfg["terms"]
    rows, warnings = [], []
    with wave.open(str(job / "pcm.wav"), "rb") as wav:
        spans = list(blocks(wav))
        if len(spans) > 1:
            warnings.append("已按低音量位置分段，编号前缀代表分段，请分段确认姓名。")
        for i, (lo, hi) in enumerate(spans, 1):
            status(f"MOSS 转写并分人 · 第 {i} / {len(spans)} 段 · {device.upper()}")
            wav.setpos(lo)
            audio = np.frombuffer(wav.readframes(hi-lo), dtype="<i2").astype(np.float32) / 32768
            duration = min(len(audio)/16000, cfg["duration"] - lo/16000)
            raw, truncated = decode(model, processor, torch, device, audio, prompt, math.ceil(duration*18+256))
            parsed, issues = parse_segments(raw, lo/16000, duration, i if len(spans)>1 else None)
            rows.extend(parsed)
            warnings.extend(issues)
            if truncated:
                warnings.append(f"第 {i} 段达到生成上限，请核对末尾。")
    if not rows:
        raise ModelProblem("没有可用的带时间发言，请检查人声和模型版本。")
    return dict(mode="moss", duration=cfg["duration"], sha256=cfg["sha256"], rows=rows, warnings=warnings)
