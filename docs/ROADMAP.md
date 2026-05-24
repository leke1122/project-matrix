# Project Matrix Roadmap

## v0.1（当前）

- [x] 扫描 README/功能表 → 卖点列表
- [x] 批量 campaign 队列（`.project-matrix/campaigns.json`）
- [x] 小红书 + 公众号 + **头条**模板生成 + PREVIEW + `screenshots.md`
- [x] MCP 工具（Cursor 调用）
- [x] 半自动发布钩子（xiaohongshu-mcp / 微信草稿 API）
- [x] Cursor Skill `project-matrix`

## v0.1.1

- [x] 本地 Web 控制台 `packages/dashboard`（http://localhost:3920）
- [x] ScreenArc 工作流桥接（录屏目录列表、挂到 campaign、录制脚本）见 [SCREENARC.md](./SCREENARC.md)

## v0.2

- [x] AI API：项目关键词提取 + 小红书搜索（xiaohongshu-mcp）+ 爆款结构报告
- [x] 产品思路文档 [PRODUCT-VISION.md](./PRODUCT-VISION.md)（统一调研→生成→主号手发）
- [x] 小红书防风控：调研后不登出、不自动拉码、风控冷却提示
- [x] 粘贴对标链接（小红书/公众号/头条）与 MCP 搜词合并分析
- [x] 配图/截图指引（调研报告 + 活动 `screenshots.md`）
- [x] 公众号 mp-data-console 本地库采样（REST · 与 MCP/粘贴链接合并）
- [x] **阶段 A**：X + LinkedIn 英文草稿（`brandEn`、手动发布）见 [EN-PLATFORMS.md](./EN-PLATFORMS.md)
- [ ] Playwright 截图任务：`matrix_capture_screenshots --url http://localhost:5173`
- [ ] 控制台内上传配图、编辑 Markdown 后保存
- [ ] 封面图 HTML→PNG（复用 xiaohongshu-mcp 思路）
- [ ] 飞书多维表审批流（对齐 RedBeacon）
- [ ] 用 OpenAI 兼容 API 润色（可选 `MATRIX_LLM_*` 环境变量）

## v0.3

- [ ] 抖音：脚本 + 字幕 + 对接 SYNAPSE / social-auto-upload 适配器
- [ ] X：线程拆分
- [ ] 统一账号登录服务（Cookie 本地加密存储）

## v0.4

- [ ] 视频：录屏片段 + edge-tts 配音 + FFmpeg 合成
- [ ] 数据回收：阅读/点赞回填多维表

## 架构对照 SYNAPSEAUTOMATION

| 模块 | SYNAPSE | project-matrix |
|------|---------|----------------|
| 账号 | 扫码入库 | 各平台 MCP/官方 API |
| 素材 | 视频矩阵 | **项目上下文** + 截图 |
| 计划 | 矩阵任务 | **卖点 campaign 队列** |
| AI | OpenManus | **Cursor Agent + Skill** |
| 发布 | 全自动 | **半自动（默认）** |
