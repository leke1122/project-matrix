# 工具条目 Schema

`tools/index.json` 顶层：

| 字段 | 类型 | 说明 |
|------|------|------|
| version | number | 索引版本，当前 1 |
| updatedAt | string | ISO 日期 |
| description | string | 库说明 |
| tools | array | 工具列表 |

每条 `tools[]`：

| 字段 | 必填 | 说明 |
|------|------|------|
| id | ✅ | 唯一标识，如 `feishu-bitable` |
| name | ✅ | 显示名 |
| category | ✅ | 见 categories/taxonomy.json |
| costTier | ✅ | `免费` \| `低` \| `中` \| `高` |
| capabilities | ✅ | 能力关键词数组 |
| scenarios | ✅ | 适用行业/场景 |
| url |  | 官网 |
| notes |  | 选型备注（禁写 API 路径） |
| valueScore |  | 1～5 性价比 |
| closedLoop |  | 是否可作数据闭环主节点 |
| replacesWhat |  | 替代什么手工流程 |
| lastReviewed |  | YYYY-MM |
