# 融合架构：Project Matrix + mp-data-console

## 能否融为一体？

**可以，但推荐「一体化运行 + 统一入口」，而不是把 Python/Vue 重写成 Node。**

| 方式 | 说明 | 推荐 |
|------|------|------|
| **运维融合（当前）** | mp-data-console 作为 `vendor/mp-data-console` 子目录，Matrix 托管安装/启动/内嵌 UI | ✅ |
| **API 融合** | 调研、粘贴链接直接读本地 SQLite（已实现 REST 调用） | ✅ |
| **代码合并** | 把抓取、Playwright、Vue 全部迁入 TypeScript | ❌ 成本高、难维护 |

小红书同理：`xiaohongshu-mcp` 是独立二进制，Matrix 只负责**拉起 + 调用**，不是合并源码。

## 融合后长什么样

```mermaid
flowchart TB
  subgraph matrix [Project Matrix :3920]
    UI[工作台 / 公众号库 / API 设置]
    API[Express API]
  end
  subgraph vendor [vendor/mp-data-console]
    BE[FastAPI :18011]
    FE[Vue :5173]
    DB[(SQLite)]
  end
  XHS[xiaohongshu-mcp :18060]
  UI --> API
  API --> BE
  UI -->|iframe| FE
  BE --> DB
  API --> XHS
```

**你只打开一个地址**：http://localhost:3920  
- **工作台**：扫描、调研、生成、发布  
- **公众号库**：内嵌 mp-data-console（扫码、抓号、看文章）  
- 启动 Matrix 时若 `autoStart: true`，会自动拉起公众号库后端+前端  

## 目录结构

```
project-matrix/
├── packages/          # Matrix 本体（Node/TS）
├── vendor/
│   └── mp-data-console/   # git clone，不提交进 Matrix 仓库
├── project-matrix.config.json
└── .project-matrix/       # 活动、调研报告、输出草稿
```

## 一键使用

```powershell
cd E:\自媒体创作\project-matrix
npm install
npm run build
npm run start
```

首次在浏览器：

1. 顶栏 → **公众号库** → **一键安装**（clone + pip + npm）  
2. **启动服务** → 在 iframe 里扫码登录并抓取对标号  
3. 回到 **工作台** → 勾选「公众号库」→ **AI 爆款调研**

或命令行安装：

```powershell
npm run setup:wechat-console
```

## 配置（`project-matrix.config.json`）

```json
"mpDataConsole": {
  "enabled": true,
  "installDir": "",
  "autoStart": true,
  "apiBaseUrl": "http://127.0.0.1:18011",
  "uiBaseUrl": "http://127.0.0.1:5173",
  "benchmarkMpNames": ["对标号昵称"]
}
```

- `installDir` 留空 → 使用 `vendor/mp-data-console`  
- 若你已有 `E:\tools\mp-data-console`，可填绝对路径继续用旧目录  

## 与独立部署的对比

| 项目 | 独立两个项目 | 融合后 |
|------|-------------|--------|
| 启动 | 开两个终端 | `npm run start` 一个 |
| 配置 | 两处 | 一个 config |
| 调研 | 手动确保 18011 在线 | 自动启动 + 状态检测 |
| 升级 mp-data-console | 自己 git pull | 在 vendor 目录 pull 或重新「一键安装」 |

## 后续可选（未做）

- 把 SQLite 迁到 `.project-matrix/wechat-mp.db` 统一数据目录  
- Matrix 内重做精简抓号 UI（逐步替代 iframe）  
- Docker Compose 一条命令起全套  

详见 [MP-DATA-CONSOLE.md](./MP-DATA-CONSOLE.md)。
