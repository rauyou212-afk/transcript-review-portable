# 转写标记与复核 · 便携版

在自己的电脑上听录音、校对字幕、确认谁说了什么。可以只用浏览器，也可以在同一个工作台里调用本机模型或自己选择的服务。

**[下载 ZIP](https://github.com/rauyou212-afk/transcript-review-portable/archive/refs/heads/main.zip)**，先把整个文件夹解压出来。第一次想看看效果，双击 `index.html`，点 **试用双音练习**。听到的是两种提示音，练习稿为虚构内容。试着把第二句的两个版本对照一下，再点 **保存工程**。

## 选一个入口

| 我想做什么 | 打开什么 | 需要准备 |
| --- | --- | --- |
| 听录音、改已有稿件、导出字幕 | 根目录 `index.html` | 电脑浏览器，推荐新版 Chrome 或 Edge。可以断网 |
| Apple 芯片 Mac 上自动转写 | `local-quickstart/QuickStart.command` | Python 3.11–3.13 和 [Mac 版模型](local-quickstart/README.md#mac)，只下 MOSS 即可 |
| Windows x64 上自动转写（试用） | `local-quickstart/QuickStart.cmd`，有合适的 NVIDIA 显卡也可选 `NVIDIA.cmd` | 64 位 Python 3.11–3.13 和 [原版 MOSS 0.9B](local-quickstart/README.md#windows) |
| 使用自己的语音服务或文字助手 | 根目录 `Start.command`（Mac）或 `Start.cmd`（Windows） | Python 3.9 或更新版本、兼容接口的地址和模型名，按需填密钥 |

**压缩包不含模型、Python、运行环境、账号和密钥。** 只做离线校对，无需安装。要用本机模型，先自行下载对应版本，双击启动器选模型文件夹，首次按回车联网准备独立环境。随后在浏览器中选录音，点 **本机转写 → 开始本机转写**，自动显示可编辑稿件。无需手填服务地址，也无需另行导入中间稿。运行时请保持启动窗口开启。

[查看模型下载、安装和常见问题](local-quickstart/README.md) · [自选模型接口示例](docs/API.md)

![内置练习的校对工作台。选中第二句，可回听并对照两份练习稿中的会议室编号。](docs/workbench.png)

## 听录音，改稿，换电脑

1. **打开录音。** 拖入浏览器能播放的文件，如 WAV、MP3 或 M4A。已有 SRT、VTT 或带时间的 JSON 稿件时，点 **导入转写结果**。可以同时选择多份稿件。只有录音时，可先做发言标记，或从上表挑一个自动转写入口。
2. **核对。** 点一句就能定位原声。核对说话人编号、修正文句、拆句、补漏、写笔记，拿不准就标疑。MOSS 的 `S01` 等编号要由你核实姓名。时间按发言段定位，多人抢话、漏句及长录音分段处尤其要回听。
3. **保存进度。** 点 **保存工程**，确认 `.复核工程.json` 已写入。录音单独保留。没有后台自动保存。要交稿时另点 **导出**，可选 SRT 字幕、Markdown 或 TXT 逐字稿。默认包含待核实和有疑问的句子，可勾选仅导出已核实内容。略过的句子与本句笔记不会进入这些成稿。
4. **换电脑。** 复制 **工程 JSON 和原录音**，在另一台电脑打开本工具，点 **打开工程**，选工程后再选原录音。即使新电脑没装模型，也能继续校对。请保留原文件，重新压缩、裁剪或转码可能无法匹配。快捷键和接口配置可在各自面板单独导出。

## 用自己的服务

打开根目录的启动器后，点 **模型接入**，选择「语音转写」或「文字辅助」，填写地址、模型名和可选的 API 密钥，再点 **添加到本页**。两种服务互相独立，可以只接其中一个。本机转写入口打开的页面也能添加其他接口。

- 语音接口可接收完整录音并返回带时间和说话人编号的稿件。没有时间数据的全文会作为一整段载入。
- 文字接口只给建议。发送前可预览和修改文字，附上本句笔记需要单独勾选。
- 本项目只提供接入口，没有公共推理服务。接口由使用者选择、管理和承担费用。具体格式见 [接口说明](docs/API.md)。

## 文件与隐私

- 直接打开 `index.html` 可离线工作。启动器只监听本机 `127.0.0.1` 的随机端口。请勿转发启动窗口显示的会话网址。用页面里的 **退出** 或在启动窗口按 Ctrl+C 结束。
- 本机推理会在系统临时目录暂存音频、模型路径和结果，结束后尝试清理。异常退出可能残留。模型位置和运行环境保存在个人目录的 `.transcript-review-local`。换机后重新选择模型、准备环境即可。
- 配置服务不会自动发出稿件。**确认发送录音** 会把整个原始文件交给你选择的服务。即使选的是视频，也会发送整份文件，包括文件内已有的元数据。请先核对目的地和服务方的数据处理方式。
- 密钥只供当前页面使用，刷新后要重填。导出的 `模型接口.local.json` 不含密钥，但包含地址和模型名。请勿把密钥写入地址或模型名。
- 工程会保存原文件名、稿件、姓名、标记、笔记和已收到的文字建议。它不含录音、接口配置和密钥。请把真实资料、模型、导出文件和配置放在代码仓库外，分享前逐项检查。

## 支持与验证范围

这是可独立使用和修改的便携版。前端使用原生 HTML、CSS 和 JavaScript，离线页面已经生成。可选的 Python 启动器负责本机通信和模型调用，Mac 推理使用 MLX，Windows 推理使用 PyTorch。

- 离线回听、保存与重开、导入导出、界面操作、模拟语音和文字接口、配置与密钥分离通过自动化测试。接口测试使用本机模拟服务，具体供应商需要自行核对兼容性。
- Apple 芯片 Mac 上在独立环境用短录音验证了单 MOSS、单 FireRedASR2-AED、单 Qwen3-ASR，以及可选的 MOSS + FireRed 双稿。短样本不能说明长会议的速度和准确率。
- Windows 目前是试用入口。已在 Mac 上为 Windows x64 / Python 3.13 解析并解包 CPU 依赖，验证安装逻辑、原版 MOSS 预处理和模拟出稿、改字、保存。**没有在 Windows 真机执行启动器或实际模型推理，CPU 和 NVIDIA 性能均未验证。** Windows 本机入口只提供原版 MOSS。

## 修改与测试

编辑 `src/` 下的页面、样式和脚本，然后在项目根目录运行以下命令。常规使用无需构建。Windows 下可将 `python3` 换成 `py -3`。

```sh
python3 -B src/build.py
python3 -B -m unittest discover -s tests -v
node tests/stage1-core.mjs
```

浏览器回归测试可用 Node.js 22 或更新版本和 Playwright。以下命令会安装测试工具和 Chromium，只在开发时需要。

```sh
npm install --no-save --package-lock=false playwright
npx playwright install chromium
node tests/portable.mjs
node tests/review.mjs
```

将环境变量 `PYTHON` 指向已安装 `imageio-ffmpeg` 的 Python，再运行 `node tests/windows-ui.mjs` 可检查 Windows 界面和模拟结果。`tests/mac.mjs` 仅用于已经准备好 MLX 环境和本地模型时的可选实测，参数见脚本开头。测试请用虚构资料。

修改后先运行 `python3 -B src/build.py` 更新离线页面，再运行 `python3 -B src/release.py` 生成 `dist/transcript-review-portable.zip`。打包脚本只收录列出的文件。新增源文件时，请同时更新 `src/release.py` 的文件清单。分享前仍需确认源码和截图中没有私人内容。

## 许可

本仓库代码按 [MIT 许可证](LICENSE) 发布。自行下载的模型、模型配套代码、Python 依赖和 [FFmpeg](https://ffmpeg.org/legal.html) 各自遵循上游许可，使用外部服务需遵循提供方条款。模型来源见 [本机转写说明](local-quickstart/README.md)。
