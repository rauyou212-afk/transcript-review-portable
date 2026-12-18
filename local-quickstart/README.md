# 用本机模型直接转写

[返回工作台说明](../README.md) · [Apple 芯片 Mac](#mac) · [Windows x64](#windows)

推荐先只装 **MOSS**。一个模型就能转写、区分说话人和标注时间。模型文件由你自己下载，启动器只安装相应的运行环境。Mac 和 Windows 的 MOSS 文件不同，换平台时请重新选择版本。

## Mac

适用于 Apple 芯片 Mac。Intel Mac 可做离线校对或[接入自己的服务](../docs/API.md)。

1. 安装 [Python 3.13 的 macOS 安装包](https://www.python.org/downloads/macos/)，用原生 arm64 运行。启动器也会查找 3.12、3.11。
2. 从下表选择需要的 **MLX 版**，下载整个模型目录，存放在工作台文件夹之外。每个模型放一个子文件夹。只要一个模型就直接选它的目录，多个模型请把它们放在同一层，选择上一级目录。
3. 双击本目录里的 `QuickStart.command`。如果弹出选择框，选上一步的文件夹。第一次按回车联网安装独立环境。安装结束会自动打开工作台。
4. 选择录音，点 **本机转写**。默认选择 MOSS，点 **开始本机转写**。需要双稿时再主动选择 MOSS + FireRed。结果直接进入工作台，逐句回听后请点 **保存工程**。

| 可下载的完整目录 | 工作台里的用途 |
| --- | --- |
| [MOSS-Transcribe-Diarize MLX 8bit](https://huggingface.co/kuotient/MOSS-Transcribe-Diarize-MLX-8bit/tree/main) | 单独转写，标记说话人编号和发言时间，可附热词 |
| [FireRedASR2-AED MLX](https://huggingface.co/mlx-community/FireRedASR2-AED-mlx/tree/main) | 单独做中文转写，或按 MOSS 的分段再听一遍，形成两份候选稿 |
| [Qwen3-ASR 1.7B MLX 8bit](https://huggingface.co/mlx-community/Qwen3-ASR-1.7B-8bit/tree/main) | 单独转写或追加对照稿 |

下载后的目录里应直接看到 `config.json`、`model.safetensors`、词表等配套文件。文件夹名字可以自定。同一层每种模型只保留一个版本。只下载 MOSS 时只显示 MOSS，另外两款单跑时不进行说话人区分。

已经装了 [Hugging Face 命令行工具](https://huggingface.co/docs/huggingface_hub/guides/cli) 的人，也可以在模型存放位置打开终端，**只执行需要的那一行**。

```sh
hf download kuotient/MOSS-Transcribe-Diarize-MLX-8bit --local-dir ./moss
hf download mlx-community/FireRedASR2-AED-mlx --local-dir ./fire
hf download mlx-community/Qwen3-ASR-1.7B-8bit --local-dir ./qwen
```

下次双击同一启动器。换目录用 `SelectModels.command`。若解压工具丢失了执行权限，可确认文件来源并在本目录终端运行 `bash QuickStart.command`。只检查文件布局可执行 `bash QuickStart.command --check --models "/你的模型总目录"`，不会安装、加载模型或记录目录。

## Windows

**试用范围为 Windows x64 的原版 MOSS-Transcribe-Diarize 0.9B。** 本机入口不提供 FireRed、Qwen3-ASR 或双稿推理。Mac 版 MLX 模型无法在这个入口加载。

1. 安装 [Python 3.13 的 Windows 64 位安装包](https://www.python.org/downloads/windows/)，保留 Python 启动器和 Tcl/Tk 组件。也可用 64 位 3.12 或 3.11。
2. 下载 [OpenMOSS-Team 原版模型的指定版本](https://huggingface.co/OpenMOSS-Team/MOSS-Transcribe-Diarize/tree/10304d926740cf5a5cee05a268086e3265197910)。在文件列表中使用下载按钮，保留原文件名，全放进同一个目录。需要下表中的 **16 个文件**。有命令行工具时，可用下方一条命令下载完整版本。
3. 双击 `QuickStart.cmd` 走 CPU 路径。若电脑装有兼容 CUDA 12.8 的 NVIDIA 显卡和驱动，可直接选 `NVIDIA.cmd`，无需先装 CPU 版。两个入口各自准备独立环境，显卡版的依赖下载量较大。
4. 选择刚才包含 `config.json` 的模型目录。如果选择窗口打不开，可以在启动窗口粘贴完整路径。启动器先校验文件，首次按回车联网安装依赖。请等安装完成，浏览器会自动打开工作台。
5. 先选一小段有说话声的录音，点 **本机转写 → 开始本机转写**。结果会带时间和 `S01`、`S02` 一类说话人编号。核对、修改，点 **保存工程**。保留原录音。
6. 下次双击同一入口会复用环境和模型目录。要换模型目录，CPU 版双击 `SelectModels.cmd`。显卡版在此目录的命令提示符中运行 `NVIDIA.cmd --choose`。

| 需要的文件 | 原文件名 |
| --- | --- |
| 权重和索引 | `model-00000-of-00001.safetensors`（约 1.82 GB）、`model.safetensors.index.json` |
| 模型程序 | `configuration_moss_transcribe_diarize.py`、`modeling_moss_transcribe_diarize.py`、`processing_moss_transcribe_diarize.py` |
| 配置 | `config.json`、`generation_config.json`、`preprocessor_config.json`、`processor_config.json` |
| 词表与模板 | `tokenizer_config.json`、`tokenizer.json`、`vocab.json`、`merges.txt`、`special_tokens_map.json`、`chat_template.jinja`、`added_tokens.json` |

如果已安装 [Hugging Face 命令行工具](https://huggingface.co/docs/huggingface_hub/guides/cli)，在想存放模型的目录打开 PowerShell，执行以下命令，下载完成后选择 `MOSS-Windows` 文件夹。

```powershell
hf download OpenMOSS-Team/MOSS-Transcribe-Diarize --revision 10304d926740cf5a5cee05a268086e3265197910 --local-dir .\MOSS-Windows
```

原版模型需要运行模型目录附带的 Python 程序，因此只加载固定版本。启动器检查所需文件的 SHA-256，模型程序和文本配置统一换行后再核对。版本不符、只有下载链接占位文件、缺少词表或权重不完整时会停止。不要自行关闭校验。仅核查目录时可在本目录运行 `.\QuickStart.cmd --check --models "D:\模型\MOSS-Windows"`。

**验证范围**　在 Mac 上验证了 Windows x64 / Python 3.13 的 CPU 依赖解析和解包、安装步骤模拟、原版预处理、模拟推理返回、分段、编辑与保存。未在 Windows 真机或 NVIDIA 显卡上运行，未用原版权重验证 CPU 或 CUDA 推理效果。遇到问题仍可双击上级目录的 `index.html` 离线校对，或使用 `Start.cmd` [自配接口](../docs/API.md)。

## 常见问题

- **打不开或安装失败。** 请先完整解压，确认 Python 版本和架构，查看启动窗口里的错误。安装依赖需要联网，Windows 可检查 [微软 VC++ x64 运行库](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist) 和磁盘空间。显卡入口还要求 [PyTorch 对应的驱动支持](https://pytorch.org/get-started/previous-versions/)。可换 CPU 入口单独试用。
- **只看见「模型接入」，没有「本机转写」。** 先保存工程，关闭旧页面。请从本目录的 QuickStart 启动器打开，选择录音后再看。上一级的 Start 用于自配接口。运行时请保持启动窗口和网页开启。
- **已有稿件怎么办。** 默认只追加对照稿，保留正在修改的内容。取消勾选后重新转写会替换核实稿、笔记和编号命名，先保存备份。想先标记已认识的人，可在「转前标记」里生成本机初稿。
- **长会议。** 本机单次限制 4 小时、3 GB，还受内存、磁盘、温度和速度影响。MOSS 会给超过约 10 分钟的录音分段。编号前缀表示分段，跨段同一编号不一定是同一人。双稿第二遍失败时会尝试保留第一遍结果。CPU 可能很慢，建议先用短样本。
- **模型、缓存与退出。** 独立 Python 环境和上次选择的模型路径存在个人目录的 `.transcript-review-local`。系统临时目录会暂存录音、解码音频、模型路径和结果。Windows 跨盘处理时可能额外复制约 1.82 GB 权重。正常结束会尝试清理，异常退出可能残留。完成后保存工程，点 **退出** 或在启动窗口按 Ctrl+C。换机请重新准备环境，保留自己下载的模型原件。

## 上游项目

应用使用 [MLX Audio](https://github.com/Blaizzy/mlx-audio)、[Transformers](https://github.com/huggingface/transformers)、[PyTorch](https://pytorch.org/) 和 [FFmpeg](https://ffmpeg.org/legal.html) 等工具。模型与转换版本请分别查看上表的下载页和 [MOSS](https://github.com/OpenMOSS/MOSS-Transcribe-Diarize)、[FireRedASR2-AED](https://huggingface.co/FireRedTeam/FireRedASR2-AED)、[Qwen3-ASR](https://github.com/QwenLM/Qwen3-ASR) 的说明。原始模型和依赖由各自项目授权。
