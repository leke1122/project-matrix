# 小红书开源工具 · 与 project-matrix 的关系

## 目标链路（你的预期）

```
爆款调研（样本 + 结构归纳）
    → AI 分析调研 JSON
    → 标题按爆款公式生成
    → 正文按 playbook 写稿（业务向，非技术）
    → 人工审阅 + 手发
```

## 已接入 / 建议安装

| 项目 | 用途 | 与本工具 |
|------|------|----------|
| [xpzouying/xiaohongshu-mcp](https://github.com/xpzouying/xiaohongshu-mcp) | 小号登录、搜词、笔记详情 | ✅ 已用（调研采样） |
| [lucasygu/redbook](https://github.com/lucasygu/redbook) | `analyze-viral`、`viral-template`、话题研究、限流检测 | ✅ 调研后可选调用；`npm i -g @lucasygu/redbook` |
| [adjfks/redbook-mcp](https://github.com/adjfks/redbook-mcp) | MCP 封装搜索/发布/互动 | 可选，与现有 MCP 二选一 |
| [vmxmy/xiaohongshu-mcp](https://github.com/vmxmy/xiaohongshu-mcp) | 粉丝/内容数据分析 | 阶段 B：养号数据回灌 |

## redbook 推荐命令（本机）

```bash
npm i -g @lucasygu/redbook

# 拆解单篇爆款
redbook analyze-viral https://www.xiaohongshu.com/explore/xxxx

# 从 1–3 篇提取标题/正文模板
redbook viral-template <url1> <url2>
```

安装后重新跑 **AI 爆款调研**，报告会出现「redbook 爆款拆解」章节；**生成草稿**时标题会优先用调研公式 + 对标结构（见 `title-blueprint.json`）。

## 标题「一篇讲完｜dwdz 全功能」说明

- **模板模式**：固定句式，**不**读调研标题公式。
- **AI 草稿模式**（`workflow.useLlmForDrafts: true`）：小红书单独一步 **标题策划**，输入：
  - 调研 `playbook.titlePatterns`
  - `replicationPlan.titleFormulas`
  - Top 对标笔记标题结构
  - redbook 拆解（若有）
  - 并明确避免空泛的「一篇讲完｜全功能」

## 养号 / 运营（借鉴方向，未自动执行）

开源社区常见思路（需人工策略，勿全自动猛操作）：

- 小号与主号分离；调研号只搜不发
- 发布前 3–7 天正常浏览、点赞同赛道笔记（MCP `list_feeds` / 手动）
- 控制发帖频率；评论引流词与笔记主题一致
- redbook `analyze-viral` 看高藏笔记的标题钩子与收藏动机

## 阶段 B（规划）

- 调研阶段自动多拆 5–8 条爆款归因（按赞藏 Top）
- 可选接入 `vmxmy` 类 MCP 的 `get_content_analytics` 反哺标题/形态
- 草稿与调研报告双向链接（标题候选写入 PREVIEW）
