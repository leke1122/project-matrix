# Project Matrix

**类似 SYNAPSEAUTOMATION，但为 Cursor 自由职业者设计**：在你搭建客户项目（如 `E:\WPS` 专员报价 PWA）时，随时 `@project-matrix` 扫描卖点 → 批量生成小红书/公众号内容 → 你确认后半自动发布。

## 你能做什么

| 能力 | 说明 |
|------|------|
| 项目扫描 | 从 README 功能表、章节提取 N 个「优点/卖点」 |
| 批量规划 | 5 个优点 → 5 条 campaign，逐条发，不一次性堆完 |
| 多平台草稿 | 首期：**小红书 + 微信公众号（草稿箱）** |
| Cursor 集成 | MCP 工具 + `.cursor/skills/project-matrix` |
| 半自动 | 生成 → `PREVIEW.md` → 你确认 → `publish --confirm` |

## 本地控制台（可视化 · **融合栈**）

在浏览器里扫描卖点、管理公众号库、查看活动队列、预览草稿：

```powershell
cd E:\自媒体创作\project-matrix
npm install
npm run build
npm run start
```

打开 **http://localhost:3920**（端口可用 `MATRIX_UI_PORT` 修改）。

| 顶栏 | 作用 |
|------|------|
| **工作台** | 扫描、调研、规划、生成草稿 |
| **公众号库** | 内嵌 mp-data-console：扫码、抓对标号、正文入库 |
| **API 设置** | 大模型 Key |

公众号库默认安装在 `vendor/mp-data-console`，随 Matrix 自动启动。详见 [UNIFIED-STACK.md](./docs/UNIFIED-STACK.md)。

```powershell
# 首次可选：命令行安装公众号库组件
npm run setup:wechat-console
```

## 快速开始

### 1. 安装

```powershell
cd E:\自媒体创作\project-matrix
npm install
npm run build
```

### 2. 配置

复制并编辑 `project-matrix.config.json`（已含 `E:\WPS` 示例）。

小红书发布需本机运行 [xiaohongshu-mcp](https://github.com/xpzouying/xiaohongshu-mcp)（扫码登录一次）。

公众号需填写 `appId` / `appSecret`，内容进入**草稿箱**，你在后台点发布。

### 3. 注册 MCP（Cursor）

在用户级或项目级 `mcp.json` 增加：

```json
{
  "mcpServers": {
    "project-matrix": {
      "command": "node",
      "args": ["E:\\自媒体创作\\project-matrix\\packages\\mcp-server\\dist\\index.js"],
      "env": {
        "PROJECT_MATRIX_ROOT": "E:\\自媒体创作\\project-matrix"
      }
    }
  }
}
```

重启 Cursor 后，在任意项目里说：

> @project-matrix 扫描 E:\WPS，先为「登录」这条卖点生成小红书+公众号 preview

### 4. CLI

```powershell
npx matrix scan --project E:\WPS
npx matrix plan --project E:\WPS
npx matrix list --project E:\WPS
npx matrix generate --project E:\WPS --campaign <campaignId>
npx matrix preview --project E:\WPS --campaign <campaignId>
npx matrix publish --project E:\WPS --campaign <campaignId> --confirm
```

## 典型流程（WPS 报价项目）

1. `matrix scan` → 得到：登录、权限、订单、SKU、保存、导出…  
2. `matrix plan` → 每条卖点一个 campaign  
3. 选 `camp-sp-1-…`，`matrix generate` → 打开 `PREVIEW.md`  
4. 在 Cursor 里让 Agent **润色**并补充截图说明  
5. 启动 `E:\WPS` 前端，`localhost:5173` 截图放进 output 目录  
6. 确认后 `matrix publish --confirm`

## 架构

```
Cursor Agent + Skill
        ↓
  MCP (matrix_* tools)
        ↓
  @project-matrix/core  ← scan / plan / generate
        ↓
  adapters: xiaohongshu-mcp | 微信 draft API
```

详见 [docs/ROADMAP.md](./docs/ROADMAP.md)。

## 合规

- 默认**半自动**，避免未审核内容直发。  
- 自动化登录/发布可能违反平台协议，请控制频率并保留人工审核。  
- 客户案例务必脱敏。

## License

MIT
