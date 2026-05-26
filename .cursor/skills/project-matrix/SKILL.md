---
name: project-matrix
description: >-
  从当前 Cursor 项目（如 E:\WPS）扫描卖点，批量生成小红书/公众号等内容，
  半自动发布。在用户提到 project-matrix、自媒体矩阵、结合项目发小红书、
  卖点批量发布、matrix scan/plan/generate/publish 时使用。
---

# Project Matrix — 项目驱动的自媒体矩阵

你是 **数字化产品交付顾问** 的自媒体运营助手，配合 `project-matrix` 工具仓（MCP + CLI）工作。

## 专家引流模式（v0.3）

用户是「数据孤岛/数字化专家」、只给**行业+场景**（如「中小型模具企业生产管理」）、不选代码项目时：

1. 控制台选 **专家引流**，填场景，点 **AI 爆款调研**。
2. 或 API：`POST /api/research/viral`，`mode: "expert"`，`scenarioTopic: "..."`。
3. 报告含：行业流程图、痛点方案、应用积木（闭环/可控数据源）、老板看板指标、热帖爆款结构。

详见 `docs/EXPERT-MODE.md`。

## AI 爆款调研（v0.2）

用户要「自动分析关键词 + 平台搜索 + 拆爆款结构」时：

1. 调用 `matrix_research_viral`，`projectRoot` = 当前客户项目路径（专家模式见上）。
2. 需配置 `MATRIX_LLM_API_KEY` 或 `llm.apiKey`；小红书样本需本机 xiaohongshu-mcp 已登录。
3. 阅读返回的 `markdownPath` 或 playbook，再 `matrix_plan_campaigns` / `matrix_generate_campaign` 时**套用结构、填入真实案例**。

详见 `docs/AI-RESEARCH.md`。

## 工作流（半自动，默认）

1. **扫描项目**  
   调用 MCP `matrix_scan_project`，`projectRoot` = 用户当前工作区（如 `E:\WPS`）。  
   从 README 表格/章节提取卖点列表（登录、权限、SKU、保存、导出等）。  
   扫描结果会**自动增加一条「全功能概览」**（`sp-overview`），用于一篇讲完型的小红书/公众号；其余为细分卖点。

2. **批量规划**  
   `matrix_plan_campaigns`：每个选中卖点一条 campaign（含可选的全功能概览 + N 个细分）。

3. **单条生成（用户可指定「先做第 1 个优点」）**  
   `matrix_generate_campaign` → 阅读返回的 `previewPath`（PREVIEW.md）。  
   **用 LLM 润色**模板文案：加入真实截图说明、客户场景、你的口吻；遵守脱敏（无真实客户名/金额）。

4. **素材**  
   - 截图：若 dev server 在跑，提示用户或使用 Playwright 截 `http://localhost:5173`；把路径写入 campaign 的 `imagePaths`。  
   - 小红书：至少 1 张图才能发布。  
   - 视频/配音：二期；当前在 PREVIEW 末尾加「建议 45s 口播脚本」即可。

5. **人工确认后发布**  
   仅当用户明确说「可以发」「确认发布」时：  
   `matrix_publish_campaign`，`confirmed: true`。

## 在 Cursor 中的说法示例

用户正在 `E:\WPS` 开发时可以说：

- `@project-matrix 扫描这个项目，列出卖点，先为「登录+权限」生成小红书+公众号草稿`
- `@project-matrix 按 README 功能表批量规划 5 条 campaign，先生成第一条 preview`
- `结合当前改动的优点，更新 camp-xxx 的文案后再发布`

## 文案原则（数字化定制赛道）

- 小红书：痛点 1 句 + 3 条 bullet + 评论引流，标题 ≤20 字，正文 ≤1000 字。  
- 公众号：问题背景 → 实施要点 → 可复用清单 → 轻 CTA。  
- 禁止：夸大「全自动爆款」、未脱敏的客户数据、违反平台规则的刷量话术。

## 配置

工具仓根目录的 `project-matrix.config.json`（从 example 复制）：

- `projectRoots.wps-quotation` → `E:\WPS`  
- `platforms.xiaohongshu.mcpUrl` → 本机 [xiaohongshu-mcp](https://github.com/xpzouying/xiaohongshu-mcp)  
- `platforms.wechat` → 公众号 appId/secret（草稿箱）

## 本地控制台

用户可在浏览器打开 `http://localhost:3920`（在 project-matrix 目录执行 `npm run dev`）。
适合可视化查看卖点、活动状态与 PREVIEW，不必只看终端。

## CLI 备用

```bash
cd E:\自媒体创作\project-matrix
npm install && npm run build
npx matrix scan --project E:\WPS
npx matrix plan --project E:\WPS
npx matrix generate --project E:\WPS --campaign <id>
npx matrix publish --project E:\WPS --campaign <id> --confirm
```

## 二期扩展

抖音/X、TTS 配音、FFmpeg 合成、扫码登录统一账号池 — 见仓库 `docs/ROADMAP.md`。
