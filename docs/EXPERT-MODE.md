# 专家引流模式

面向**个人 IP / 数据孤岛解决专家**：不绑定客户代码仓库，按「行业 + 场景」做调研与引流内容。

## 怎么用

1. 打开控制台 http://127.0.0.1:3920
2. 工作模式选 **「专家引流」**
3. 填写场景，例如：`中小型模具企业生产管理`
4. 勾选调研样本来源（可任意组合，无需全部勾选）：
   - **互联网内容搜集**（默认开）：按关键词检索公开网页，无对标号也可用
   - **公众号库**：本地已抓取正文
   - **调研小号 MCP**：小红书爆款笔记
5. 点 **「AI 爆款调研」** → 报告含 **配图建议**（小红书轮播 + 公众号插图）

## 输出内容

报告保存在 `expert-ip/scenarios/<场景>/.project-matrix/research/`，包含：

- 行业典型流程 + **Mermaid 流程图**
- 痛点 → 根因 → 老板决策问题
- **应用积木方案**（数据来源、是否闭环、可靠性、成本档）
- 分阶段落地与预期效果
- **老板看板核心指标** + 建议图表类型
- 平台热帖 / 互联网 / 公众号样本 + 爆款结构 playbook
- **配图建议**（封面、算账表、Mermaid 沙盘、CTA 清单 mockup）
- 引流钩子与评论 CTA

## 互联网检索配置

`project-matrix.config.json` → `research.webSearch`：

| 字段 | 说明 |
|------|------|
| `provider` | `auto`（有 Key 用 Serper，否则 Jina）/ `serper` / `jina` |
| `apiKey` | [Serper](https://serper.dev) API Key，可选，质量更稳 |
| `maxKeywordsPerRun` | 单次调研最多搜几个词 |

无需对标账号时，可**只勾选「互联网内容搜集」**完成调研。

## 数据选型原则（写入 AI）

- 数据闭环，拒绝孤岛
- 优先 ERP/MES/财务等可控来源
- 不采纳不可靠、不可审计的外部数据

## LangGPT 人设提示词

专家 IP 的「全局人设 + 小红书/公众号平台规范」存放在：

`expert-ip/prompts/`

| 文件 | 用途 |
|------|------|
| `00-global-persona.md` | 效能重构师定位、商业闭环、通用 Rules |
| `01-xiaohongshu.md` | 五段式正文、标题公式、Emoji 与禁技术词 |
| `02-wechat.md` | 微型商业白皮书结构、Mermaid、定制 CTA |
| `03-vocabulary.md` | API→工具插座 等业务词汇替换表 |

`project-matrix.config.json` → `expert.persona` / `tagline` / `ctaBrand` 与上述文件一并注入调研与写稿 LLM。

修改人设后无需改代码：编辑 Markdown → 重新「AI 爆款调研」或「生成草稿」即可。

## 后续

调研完成后可 **批量规划 → 生成草稿**（卖点自动变为该场景一条概览）。
