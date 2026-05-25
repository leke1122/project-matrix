# 草稿生成说明

## 两种模式

| 模式 | 何时使用 | 是否用调研报告 | 是否 AI |
|------|----------|----------------|---------|
| **AI 草稿（默认）** | `llm` 已配置且 `workflow.useLlmForDrafts: true`，且项目下存在 `viral-*.json` | ✅ 读最新调研 JSON（playbook、样本 Top 笔记、产品理解、复刻方案） | ✅ |
| **模板草稿（回退）** | 未配置 API、未跑调研、或 AI 调用失败 | ❌ 仅用扫描卖点 + 固定句式 | ❌ |

## AI 草稿不会写什么

提示词中明确禁止面向开发者的内容：API 路径、Docker、npm、环境变量、路由表、技术栈等。

面向：**业务负责人、财务、运营** — 痛点、场景、业务结果、演示与评论引流。

## 推荐流程

1. 扫描卖点  
2. **AI 爆款调研**（务必先跑，草稿才会「抄结构」对标笔记）  
3. 批量规划 → **生成草稿**  
4. 人工审阅后手发  

## 配置

```json
"workflow": {
  "useLlmForDrafts": true
}
```

## 标题策划（小红书）

开启 `useLlmForDrafts` 后，小红书会：

1. 读取最新 `viral-*.json`
2. **先**调用 `synthesizeViralTitle`（对标标题结构 + playbook 公式 + redbook 拆解）
3. **再**写正文，并锁定已定标题

输出目录中的 `title-blueprint.json` 含 3 个候选标题与选用理由。

详见 [XHS-OPEN-SOURCE.md](./XHS-OPEN-SOURCE.md)。
