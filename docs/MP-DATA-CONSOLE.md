# mp-data-console 接入说明

> **融合模式**：mp-data-console 作为 `vendor/mp-data-console` 与 Project Matrix 同仓运行，控制台顶栏「公众号库」内嵌管理界面。详见 [UNIFIED-STACK.md](./UNIFIED-STACK.md)。

Project Matrix 通过 **REST API** 读取 mp-data-console 本地 SQLite 中的公众号正文，用于爆款调研采样（与小红书 MCP、粘贴链接并行）。

## 架构

```mermaid
flowchart LR
  UI[Matrix 控制台] -->|POST /api/research/viral| Core[project-matrix core]
  Core -->|GET /api/v1/articles| MP[mp-data-console :18011]
  MP --> DB[(SQLite 正文库)]
  XHS[xiaohongshu-mcp] --> Core
```

## 一次性准备

1. **推荐（融合）**：在 Matrix 控制台顶栏 → **公众号库** → **一键安装** → **启动服务**

   或命令行：

   ```powershell
   cd E:\自媒体创作\project-matrix
   npm run setup:wechat-console
   npm run start
   ```

   安装目录：`project-matrix/vendor/mp-data-console`（与 Matrix 一体，无需单独 clone 到 E:\tools）

2. **旧方式（独立目录）**：仍可在 config 里设 `"installDir": "E:\\tools\\mp-data-console"`

2. **扫码登录**微信公众平台，搜索并抓取 1～2 个对标公众号（建议 20～50 篇、含正文）。

3. **确认 Matrix 配置**（`project-matrix.config.json`）：

   ```json
   "wechat": {
     "mpDataConsole": {
       "enabled": true,
       "apiBaseUrl": "http://127.0.0.1:18011",
       "maxKeywordsPerRun": 4,
       "maxArticlesPerKeyword": 5,
       "benchmarkMpNames": ["对标号昵称1", "对标号2"]
     }
   }
   ```

   - `benchmarkMpNames` 留空 = 搜全库  
   - 填写后 = 只在已抓取的对标号内检索（推荐）

## Matrix 中的行为

| 场景 | 行为 |
|------|------|
| 勾选「公众号库 · mp-data-console」 | 用调研关键词调用 `GET /api/v1/articles?keyword=`，样本桶名为 `公众号库·{关键词}` |
| 粘贴公众号链接 | 优先 `getMpArticleByUrl` 读库内全文，未命中再页面抓取 |
| 与小红书 MCP | 互不影响，样本合并后统一做爆款归因 |

## 控制台

- 左侧勾选 **「公众号库 · mp-data-console」**（默认开启）
- 状态行显示：公众号数 / 文章数 / 是否为空库
- 调研报告头会标注 `mp-data-console: 已连接` 或警告

## 发现对标号（可选）

mp-data-console 前端可搜索公众号；Matrix 也可调用：

- `GET /api/mp-data-console/status` — 连接与库统计  
- mp-data-console 自身：`GET /api/v1/mps/search?keyword=数字化`（需已登录微信后台）

更多发现流程见 [WECHAT-BENCHMARK.md](./WECHAT-BENCHMARK.md)。

## 故障排查

| 现象 | 处理 |
|------|------|
| 未连接 18011 | 确认 `./dev.sh` 或 `uvicorn` 已启动 |
| 已连接但 0 篇文章 | 在前端提交抓取任务并等待 success |
| 关键词无结果 | 扩大抓取范围，或去掉 `benchmarkMpNames` 限制 |
| 粘贴链接仍短摘要 | 该 URL 不在库内，先在 mp-data-console 同步该号 |

## MCP 与 REST 的关系

mp-data-console 同时提供 **MCP 工具**（`search_articles` 等）给 Cursor 直接使用；Project Matrix 调研流程走 **HTTP REST**，无需在 Cursor 里再配一遍 MCP 即可在控制台一键调研。
