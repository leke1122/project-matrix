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

### 2. 小红书 MCP（可选 · 建议小号）

调研按钮上方可勾选 **「调研小号 · 仅搜样本」**：

| 勾选 | 行为 |
|------|------|
| **不勾选** | 纯 AI 分析 |
| **勾选** | 小号 MCP **只搜关键词样本**，**不发布** |

**安全策略（v0.3+，写进 config）：**

```json
"platforms": {
  "xiaohongshu": {
    "researchMcpUrl": "http://127.0.0.1:18060",
    "publishMcpUrl": "",
    "researchMode": {
      "searchOnly": true,
      "delayBetweenSearchesMs": 8000,
      "maxSearchesPerRun": 4,
      "logoutAfterResearch": true
    }
  }
}
```

- **researchMcpUrl**：小号专用 MCP（可与发布分离，例如 `:18061` 另起实例）
- **searchOnly: true**：控制台「确认发布」**不会**走 MCP 发帖，请 App 手动发
- **限频**：默认每次最多 4 词、间隔 8 秒
- **logoutAfterResearch**：调研结束调用 MCP 清除 cookies（小号下次需重新扫码）

> **不建议**在工具里做「模拟切换 IP」等规避动作——无法保证有效，且可能违反平台规则。稳妥做法：**小号 + 低频搜索 + 主号手动发布**。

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
