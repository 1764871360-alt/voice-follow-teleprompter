# 随声提词器

一款隐私优先的本地提词器：让逐字稿跟着你的声音翻页，并在电脑上直接完成摄像头录制。

适合短视频、演讲、课程、会议和视频面试。新版 Edge / Chrome 会优先直接录制 MP4；不支持 MP4 的浏览器会安全保留 WebM。稿件、设置和录像默认只留在你的电脑，不需要账号，也不会上传云端。

![随声提词器界面](docs/screenshot.png)

## 主要功能

- 智能短卡：按提词框宽度和字号自然拆句，减少眼睛左右移动。
- 语音停顿翻页：说完一张并停顿片刻，自动进入下一张。
- 情绪提示持续显示：`[微笑｜看镜头]` 会保留到下一条提示出现。
- 连续滚动模式：适合长篇演讲，也可随时改回短卡。
- 可调提词框：宽度、高度、字号和镜头位置都能调整。
- 本地摄像头录制：优先 MP4，旧浏览器回退到 WebM。
- TXT 导入导出：稿件不锁在软件里。
- 时长提醒：自定义目标时长，接近或超过时给出提示。
- 隐私优先：本地服务只监听 `127.0.0.1`，拒绝局域网访问。

## Windows 免安装版

1. 从 [Releases](https://github.com/1764871360-alt/voice-follow-teleprompter/releases) 下载最新版 ZIP。
2. 解压到普通文件夹。
3. 双击 `启动随声提词器.cmd`。
4. 首次使用摄像头或语音跟随时，允许 Edge / Chrome 使用摄像头和麦克风。

不需要安装 Python。录像保存在解压目录下的 `recordings` 文件夹。

## 操作手册

- [01｜顶部中央摄像头的最佳提词设置](docs/操作手册.md#01顶部中央摄像头的最佳提词设置)：固定在顶部后按 `F11` 全屏，让字幕尽量贴近摄像头，减少视线偏移。

## 写稿格式

提示单独占一行，用半角或全角方括号都可以：

```text
[微笑｜看镜头]
大家好，今天分享一个让表达更清楚的小方法。

[自然｜语速放慢]
先说结论，再讲三个重点，最后用一句话收尾。
```

一条提示会应用到后面的每张短卡，直到出现新的提示。首次启动内置“60 秒口播”和“3–5 分钟分享”两个无个人信息的示例。

## 快捷键

| 按键 | 功能 |
|---|---|
| `Space` | 开始 / 暂停 |
| `←` / `→` | 上一张 / 下一张 |
| `V` | 开关语音跟随 |
| `R` | 开始 / 停止录像 |
| `E` | 打开稿件编辑器 |
| `P` | 固定 / 取消固定在顶部 |
| `C` | 显示 / 隐藏摄像头预览 |

## 录像格式

软件按以下顺序选择浏览器支持的格式：

1. `video/mp4;codecs=avc1,mp4a.40.2`
2. 其他浏览器支持的 MP4 组合
3. `video/webm;codecs=vp9,opus`
4. 普通 WebM

如果系统 `PATH` 中已经有 FFmpeg，本地服务可以把回退产生的 WebM 额外转换为 MP4；免安装包不会捆绑 FFmpeg。没有 FFmpeg 时原录像仍会安全保存。

## 从源码运行

需要 Python 3.10 或更高版本，不依赖第三方运行库：

```powershell
python server.py
```

然后访问终端显示的本地地址。也可以直接运行 `启动随声提词器.cmd`，启动脚本会寻找可用端口并打开 Edge 或 Chrome。

## 开发、测试与打包

需要 Node.js 20+ 和 Python 3.10+：

```powershell
node --test tests/core.test.mjs
python -m unittest tests/test_server.py
python tests/privacy_scan.py
```

构建 Windows 免安装包：

```powershell
python -m pip install -r requirements-build.txt
pwsh -File scripts/build-release.ps1 -Version 1.0.0
```

构建使用 PyInstaller 6.21.0，第三方说明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。

## 常见问题

**为什么双击 `index.html` 后不能录像？**

请使用启动脚本打开。浏览器的摄像头权限和本地保存接口需要本地服务。

**录像会上传吗？**

不会。网页资源和保存接口都来自本机，服务只接受本机请求。

**为什么保存的是 WebM？**

浏览器没有提供可用的 MP4 录制能力。WebM 是原始录像，不影响内容完整性；可升级 Edge / Chrome，或自行安装 FFmpeg 后再录制。

**关闭浏览器会丢录像吗？**

录制或保存过程中，页面会提醒不要关闭。看到“录像已保存”后再关闭最稳妥。

## 参与贡献与安全

欢迎阅读 [CONTRIBUTING.md](CONTRIBUTING.md) 后提交 Issue 或 Pull Request。安全问题请按 [SECURITY.md](SECURITY.md) 说明私下报告，不要在公开 Issue 中放入稿件、录像或设备信息。

## 许可证

[MIT License](LICENSE) © 2026 [1764871360-alt](https://github.com/1764871360-alt)
