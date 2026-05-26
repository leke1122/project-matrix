# AI 深度调研 · 产品说明

Project Matrix 定位为 **贴合个人 IP 的 AI 深度调研与内容矩阵系统**，对标智谱清言 / Gemini Deep Research 的「研究 → 报告 → 可发布内容」链路，并强化 **多平台自媒体 + 定制落地引流**。

## 两大场景

### 场景 1 · 深度研究 · 项目能力

**输入**：本地代码项目路径  
**输出**：

- 产品能力、适合谁、解决什么痛点
- 各平台爆款结构 playbook
- 小红书 / 公众号 / 头条 / X / LinkedIn / Facebook 可发布草稿
- 项目演示截图指引

**配置**：`workflow.useExpertPersonaForProjects: true` 可让项目稿也统一「效能重构师」口吻。

### 场景 2 · 深度研究 · 行业报告（商业交付物）

**输入**：任意行业/场景（如「模具厂生产管理利润」）  
**输出**（三份文件）：

| 文件 | 用途 |
|------|------|
| `viral-*.md` | 综合调研 + 爆款结构 + 方案摘要 |
| `industry-report-*.md` | **可售卖行业白皮书**（独立 Markdown） |
| `media-pack-*.md` | **配图建议 + 短视频/口播脚本** |

行业报告固定章节：

1. 执行摘要  
2. 急需解决的问题（不解决代价）  
3. 如何提高效率  
4. 如何提高利润（算账框架）  
5. 用什么应用实现（工具插座表）  
6. 管理者决策指标  
7. 分阶段落地  
8. 可行性结论 + 参考来源  

读者应在 3 分钟内对号入座，并知道用什么工具、怎么算账、怎么决策。

## 深度调研管线

参考开源范式 [GPT Researcher](https://github.com/assafelovic/gpt-researcher)、[dzhng/deep-research](https://github.com/dzhng/deep-research)：

```
Plan → Search（DuckDuckGo+百度+Jina 免费多源）→ 工具 KB 选型 → Synthesize → Media Pack → 各平台写稿
```

配置：`research.deepResearch` · `research.webSearch` · `research.toolKnowledgeBase`

## 互联网检索（免 API Key）

`research.webSearch.provider` 推荐 **`multi`**：

| 引擎 | 说明 |
|------|------|
| DuckDuckGo | 免费，偏国际 |
| 百度 (Jina Reader) | 免费，偏中文 |
| Jina s.jina.ai | 聚合摘要 |

可选 Serper Key 增强，非必须。

## 工具知识库

- 本地：`expert-ip/tool-knowledge/tools/index.json`
- GitHub：`research.toolKnowledgeBase.githubRepo`
- 场景2：**KB 命中 + 互联网新工具 → LLM 性价比排序 → 行业报告工具章**

## 海外平台

批量规划勾选 **含海外平台** → X + LinkedIn + Facebook（LLM 英文稿）

## 商业闭环

```
行业报告/工具沙盘（慷慨输出）→ 多平台内容引流 → 智序AIGC空间定制落地
```

## 快速开始

1. 控制台 → **深度研究 · 行业报告**  
2. 填写场景，勾选 **互联网搜集** + **工具知识库**  
3. **开始深度研究**  
4. 查看 `expert-ip/scenarios/<场景>/.project-matrix/research/`  
5. **批量规划 → 生成草稿**  

## 后续可增强

- Serper API Key 提升检索质量  
- GPT Researcher 子进程集成（更长报告）  
- 飞书 doc / PDF 导出行业报告  
- 视频自动合成（TTS + ScreenArc 录屏）
