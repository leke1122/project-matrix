# 工具知识库（Tool Knowledge Base）

场景2 深度研究时会：

1. 从本目录 `tools/index.json`（或 GitHub 远程仓库）加载已评估工具  
2. 用 **DuckDuckGo + 百度 + Jina** 免费搜索互联网新工具  
3. LLM 综合评估 → **最具性价比积木方案**（写入行业报告）

## GitHub 同步

完整可独立推送的仓库目录：`tool-stack-kb/`（当前 **54** 条，含 **WPS 主能力** 8 条）。

在 `project-matrix.config.json` 配置：

```json
"toolKnowledgeBase": {
  "enabled": true,
  "githubRepo": "leke1122/project-matrix",
  "branch": "main",
  "indexPath": "tools/index.json",
  "localPath": "expert-ip/tool-knowledge"
}
```

- **本地开发**：编辑 `expert-ip/tool-knowledge/tools/index.json` 或 `tool-stack-kb/tools/index.json`（二者已同步）  
- **远程拉取**：已配置 `leke1122/project-matrix`，push 后 Matrix 会从 GitHub 拉取 `expert-ip/tool-knowledge/tools/index.json`  

### 推送到 GitHub（与主仓库一体）

工具知识库随 [leke1122/project-matrix](https://github.com/leke1122/project-matrix) 一起推送，无需单独仓库。

```powershell
cd e:\自媒体创作\project-matrix
git add expert-ip/tool-knowledge tool-stack-kb
git commit -m "feat: add tool knowledge base with WPS capabilities"
git branch -M main
git push -u origin main
```

远程索引路径：`expert-ip/tool-knowledge/tools/index.json`

## 条目格式

见 `tools/index.json`：`id`, `name`, `category`, `costTier`, `capabilities`, `scenarios`, `url`, `notes`, `valueScore`, `closedLoop`, `replacesWhat`, `lastReviewed`

## 分类覆盖（54 条）

| 类别 | 代表工具 |
|------|----------|
| **WPS 主能力（优先）** | WPS多维表格、金山文档在线、AirScript、Python脚本、智能表单、开放平台、WPS AI、智序定制 |
| 低代码/协作底座 | 飞书多维表、妙搭、明道云、维格表、宜搭、轻流 |
| 自动化/管道 | n8n、Make、Zapier、飞书自动化、GitHub Actions |
| RPA | 影刀、实在RPA |
| BI/看板 | Metabase、Power BI、Superset、Streamlit |
| 数据处理 | Power Query、PostgreSQL |
| AI/智能体 | Dify、Coze、FastGPT、即梦、Jina Reader |
| 制造/ERP | 黑湖小工单、简道云、金蝶精斗云 |
| 外贸/CRM | 小满OKKI、HubSpot、Shopify、智序签单 |
| 财务 | 合思、用友好会计 |

## 维护建议

- 每发现好用工具：追加一条 + `lastReviewed`  
- 定期 push 到 GitHub，团队共用同一知识库  
- 场景2 报告中的「工具栈表」= KB 命中 + 互联网新发现 的综合结果
