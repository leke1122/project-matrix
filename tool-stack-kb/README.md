# Tool Stack KB · 工具插座知识库

> 为 [Project Matrix](https://github.com) 深度调研 / 行业报告场景2 提供**已评估的互联网应用能力清单**。  
> 与互联网实时搜索结合，由 AI 综合评估**最具性价比的积木方案**。

## 用途

- 场景2「行业深度报告」：KB 命中 + 互联网新工具 → 性价比排序  
- 自媒体「工具插座」内容：可引用名称、成本档、适用场景  
- 团队共建：PR 追加工具条目，版本化管理  

## 目录结构

```
tool-stack-kb/
├── README.md
├── SCHEMA.md          # 字段说明
├── tools/
│   └── index.json     # 主索引（Matrix 读取此文件）
└── categories/
    └── taxonomy.json  # 分类词典
```

## 接入 Project Matrix

在 `project-matrix.config.json`：

```json
"toolKnowledgeBase": {
  "enabled": true,
  "githubRepo": "leke1122/project-matrix",
  "branch": "main",
  "indexPath": "expert-ip/tool-knowledge/tools/index.json"
}
```

本地开发可设 `"localPath": "../tool-stack-kb"`（相对 matrix 根目录）。

## 如何贡献新工具

1. 编辑 `tools/index.json`，按 [SCHEMA.md](./SCHEMA.md) 追加条目  
2. `id` 全局唯一，英文 kebab-case  
3. `valueScore` 1～5：中小企业性价比主观分（5=强烈推荐试点）  
4. `closedLoop`：能否作为该业务对象的主数据/闭环节点  
5. `lastReviewed`：YYYY-MM  

## 许可

MIT · 工具名称与商标归各厂商所有
