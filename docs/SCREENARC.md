# ScreenArc × Project Matrix

## 能否「接到」Project Matrix？

**能，但是工作流集成，不是把 ScreenArc 嵌进网页里。**

[ScreenArc](https://github.com/tamnguyenvan/screenarc) 是 **Electron 桌面应用**，没有官方 CLI / HTTP API。录屏文件默认在：

```text
%USERPROFILE%\.screenarc\
  ScreenArc-recording-<时间戳>-screen.mp4
  ScreenArc-recording-<时间戳>.json
```

Project Matrix 通过 **目录桥接** 与它协作：

1. 控制台生成「录制脚本」（要演示的 URL / 步骤）
2. 你打开 ScreenArc 录屏 → 时间线里自动 zoom → 导出 MP4
3. 在控制台把 MP4 **挂到当前 campaign** → 再半自动发小红书/抖音

## 配置 `project-matrix.config.json`

```json
"screenarc": {
  "enabled": true,
  "appPath": "C:\\Program Files\\ScreenArc\\ScreenArc.exe",
  "recordingsDir": ""
}
```

`recordingsDir` 留空则使用 `%USERPROFILE%\.screenarc`。

## 深度集成（需改 ScreenArc 源码）

若希望「Matrix 一点就开始录」，需要给 ScreenArc 提 PR 或自维护 fork，例如：

- 自定义协议 `screenarc://record?url=http://localhost:5173`
- 或本地 HTTP `127.0.0.1:3921/start-recording`

当前 upstream **未提供** 这些接口。

## 替代：全自动无 GUI

若必须全命令行、不要打开 ScreenArc：

- 录屏：OBS CLI / ffmpeg gdigrab
- 镜头感：OpenScreen（同样为桌面应用）
- 剪片：Montage AI / ReelForge

ScreenArc 的价值在 **鼠标跟拍 + 时间线**，适合你们演示 WPS/多维表项目。
