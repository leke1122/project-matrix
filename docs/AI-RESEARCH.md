# AI 爆款调研（新手版）

## 干什么用？

点一次 **「AI 爆款调研」**，系统会：

1. **深度扫描**当前项目文件夹（README、docs、package.json、路由/API 线索）
2. **AI 产品理解** → 归纳功能、用户、痛点、场景（不只读功能表）
3. **AI 关键词扩展** → 文档里的词 + **用户会搜但文档没写的词**（痛点型、场景型）
4. （可选）xiaohongshu-mcp 按词搜小红书样本
5. **AI 总结**爆款标题/结构 playbook
结果保存在：

`你的项目\.project-matrix\research\viral-日期.md`

## 原理（不是 GitHub 上的独立项目）

**AI 爆款调研** 是 project-matrix 内置功能，流程如下：

1. **本地深度扫描**：只读你选中的**那一个项目文件夹**
2. **大模型 API（3 轮）**：产品理解 → 搜索意图关键词 → 结构 playbook
3. **可选**：xiaohongshu-mcp 验证/采样小红书真实笔记

### 关键词为什么可以「文档里没有」？

文档写的是**产品语言**（如 `/reconciliation-plugin`），用户搜的是**痛点语言**（如「多维表对账太麻烦」）。

新版流程会先让 AI 理解「这是给谁用的、解决什么痛」，再专门生成 **searchIntent / painPoint** 类关键词。  
报告里会分开展示：**文档已有词** vs **用户搜索词（文档可能未写）**。

> **说明**：`trafficHint（高/中/低）` 是模型经验推断，不是真实搜索指数。要更准可接小红书 MCP 样本或第三方指数 API（后续可加）。

报告保存在：**当前项目** 下的 `.project-matrix/research/`，不会写到别的目录。

> **注意**：`project-matrix.config.json` 里的 `brand`（品牌受众）**不应**影响关键词。若曾出现 WPS/装修等与当前项目无关的词，是旧版把全局 brand 传给了 AI，已修复为「仅依据当前文件夹材料」。

### 1. AI 接口（必填）

任选一种：

**方式 A：环境变量（推荐）**

```powershell
$env:MATRIX_LLM_API_KEY = "你的密钥"
$env:MATRIX_LLM_BASE_URL = "https://api.deepseek.com/v1"   # 按你的服务商改
$env:MATRIX_LLM_MODEL = "deepseek-chat"
```

**方式 B：控制台（推荐）**

打开 http://localhost:3920 → 左侧 **AI 接口配置**：

1. **AI 服务商** 下拉选择（DeepSeek、智谱、通义、Kimi、OpenAI、硅基流动等）
2. 接口地址、模型会**自动填好**
3. 填入 API Key → 点 **API 自检**（验证 Key、模型、余额/额度）
4. 自检通过后再 **保存 API 配置**

**方式 C：配置文件**

编辑 `project-matrix.config.json`：

```json
"llm": {
  "provider": "deepseek",
  "apiKey": "你的密钥",
  "baseUrl": "https://api.deepseek.com/v1",
  "model": "deepseek-chat"
}
```

支持 **OpenAI 兼容** 的国内服务（DeepSeek、通义、Moonshot 等）。

勾选 **「调研小号」** 时，调研开始前会自动 **检测大模型 API**（轻量对话 + 余额提示），通过后再进入扫描与搜词。

默认勾选 **「快速调研」**（约 8～15 分钟）：只搜 4 个高优先级词、批间等待更短、合并 AI 轮次、不拉笔记详情。取消勾选则走完整调研（更全但更慢）。

**redbook 话题校验**（可选）：若本机已安装 [redbook CLI](https://github.com/lucasygu/redbook)（`npm i -g @lucasygu/redbook`），调研时会与 MCP 搜词 **并行** 对 Top 2～3 个 `aiTraffic` 词执行 `redbook topics`，总耗时上限约 **22 秒**；未安装则自动跳过。可在 config 关闭：`research.redbookTopics.enabled: false`。

### 2. 小红书 MCP（可选 · 建议小号）

调研按钮上方可勾选 **「调研小号 · 仅搜样本」**：

| 勾选 | 行为 |
|------|------|
| **不勾选** | 纯 AI 分析 |
| **勾选** | 小号 MCP **只搜关键词样本**，**不发布** |

**安全策略（防「Requests too frequent」）：**

```json
"platforms": {
  "xiaohongshu": {
    "researchMcpUrl": "http://127.0.0.1:18060",
    "publishMcpUrl": "",
    "researchMode": {
      "searchOnly": true,
      "delayBetweenSearchesMs": 12000,
      "maxSearchesPerRun": 3,
      "maxTotalKeywordSearches": 4,
      "logoutAfterResearch": false
    }
  }
}
```

| 原则 | 说明 |
|------|------|
| **双账号** | 调研小号只搜；**主号只在 App 手动发** |
| **login 一次** | `logoutAfterResearch: false`（默认），避免每次调研都重新扫码 |
| **少点二维码** | 控制台启动 MCP 时**不再自动拉码**；用「打开登录窗口」扫码一次即可 |
| **限频** | 快速调研约 4 词；词间 ≥10s，批间暂停 |
| **风控冷却** | 出现 Security Verification 时等待 20～40 分钟，勿连点按钮 |

- **researchMcpUrl**：小号专用 MCP（与主号发布分离）
- **searchOnly: true**：「可选：推草稿箱」**不会**代替主号发帖

### 3. 登录调研小号（建议流程）

1. 勾选「调研小号」→ 点 **「启动调研小号 MCP」**（仅启动服务，不自动刷二维码）
2. 点 **「打开登录窗口」** → 小红书 App **扫码一次**
3. 点 **「刷新状态」** → 显示已登录
4. 再点 **「AI 爆款调研」**（未登录时会提示，**不会**自动狂拉二维码）

若被风控：点 **「清除登录缓存」**，等待冷却后再试。

也可双击 `E:\tools\xiaohongshu-mcp\start-research-mcp.bat` 手动启动。

> **不建议**模拟切换 IP。稳妥做法：**小号低频搜 + Cookie 保留 + 主号手动发布**。

完整产品流水线见 [PRODUCT-VISION.md](./PRODUCT-VISION.md)。

## 和 GitHub 那些项目啥关系？

逻辑参考开源做法（不是去爬 GitHub）：

- [redbook](https://github.com/lucasygu/redbook) — 关键词、爆款拆解、模板
- [MediaCrawler](https://github.com/NanmiCoder/MediaCrawler) — 平台采集思路
- [content-intelligence](https://github.com/zinan92/content-intelligence) — 归因报告

我们把它收成：**项目 → 关键词 → 小红书样本 → 结构报告 → 再生成你的笔记**。

## 推荐顺序

1. 选项目文件夹（如 `E:\WPS`）
2. **AI 爆款调研**
3. 看报告里的「标题套路 / 正文结构」
4. **扫描卖点** → **批量规划** → **生成草稿**（套你自己的案例）

## 样本笔记：链接、类型、爆款归因

调研报告里每条样本现在会尽量带上：

| 字段 | 说明 |
|------|------|
| **链接** | 由 `noteId` 拼出 `https://www.xiaohongshu.com/explore/{id}`（MCP 若返回直链则优先用） |
| **类型** | **图文** / **视频** / 未知（从 MCP 的 `type` / `note_type` 等字段推断） |
| **互动** | 赞 / 藏 / 评 |

并新增两节：

- **爆款归因**：AI 根据标题、摘要、互动推断「为什么火」（主因：标题 / 内容 / 封面 / 视频 / 互动 / 综合）
- **本项目最佳复刻方案**：建议做图文还是视频、标题公式、结构、封面要点、如何套你的真实项目

配置项（可选）：

```json
"research": {
  "maxNotesPerKeyword": 8,
  "maxNoteDetailFetches": 6
}
```

`maxNoteDetailFetches`：对 Top 样本再调 MCP **笔记详情**（正文更长、类型更准），默认 6 条，每条间隔约 2.5s。

### 能力边界（重要）

| 能力 | 当前 project-matrix | 要做到更准 |
|------|---------------------|------------|
| 标题 / 正文文字 | ✅ 搜索 + 可选详情 + LLM 归因 | — |
| 链接 / 图文·视频类型 | ✅ 已标注 | 依赖 MCP 返回字段 |
| 封面图 / 视频画面「看懂」 | ⚠️ 仅文字推断，**未接视觉模型** | 智谱 GLM-4V、GPT-4o 等多模态 API，或 redbook |
| 评论主题 / 爆款分 | ⚠️ 部分（评数量；主题需详情+评论 API） | `redbook analyze-viral`、`rednote_get_note_detail` |
| 像素级复刻封面 | ❌ | 人工 + 设计工具 / AI 生图 |

### 可集成的 GitHub 工具 / Skills

| 项目 | 用途 | 链接 |
|------|------|------|
| **redbook** | `analyze-viral` 拆钩子/互动/结构，`viral-template` 抽模板；带 Agent Skill | https://github.com/lucasygu/redbook |
| **rednote-analyzer-mcp** | MCP：`rednote_analyze_note`、`rednote_extract_patterns` 批量规律 | https://github.com/ShellyDeng08/rednote-analyzer-mcp |
| **xiaohongshu-mcp**（你已在用） | 搜索、详情、发布；project-matrix 调研小号基于此 | 本机 `E:\tools\xiaohongshu-mcp` |
| **content-intelligence** | 爆款归因报告思路（可参考 prompt） | https://github.com/zinan92/content-intelligence |

**推荐组合（你的场景）**：

1. project-matrix：**关键词 → 样本列表（带链接+类型）→ 归因 + 复刻方案 → 批量规划/草稿**
2. 对报告里 Top 1～3 条链接，用 **redbook**：`redbook analyze-viral <url> --json` 做二次校验（尤其标题钩子、评论主题）
3. 若要「封面好不好」：导出封面 URL + 多模态模型打分（后续可在 matrix 里加可选步骤）

在 Cursor 里可把 redbook 的 `SKILL.md` 加到用户 Skills，让 Agent 在调研后自动对样本链接跑 `analyze-viral`。
