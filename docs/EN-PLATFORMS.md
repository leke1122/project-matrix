# 英文平台 · 阶段 A（X + LinkedIn）

阶段 A 提供 **英文草稿生成 + 手动发布**，不接 X / LinkedIn 官方 API。

## 配置

在 `project-matrix.config.json` 中设置英文品牌人设：

```json
"brandEn": {
  "name": "Digital Delivery Notes",
  "author": "Your Name",
  "tone": "Professional, case-study driven, no hype",
  "audience": "SMB ops leaders evaluating spreadsheet-based workflows"
}
```

批量规划时勾选 **「含英文平台 (X + LinkedIn)」**，或在 `/api/plan` 传 `includeEnglish: true`。

## 输出文件

| 文件 | 说明 |
|------|------|
| `x.md` | X 推文串（3–6 条，每条约 ≤280 字符） |
| `linkedin.md` | LinkedIn 长文案例帖 |

控制台活动详情页有 **X** / **LinkedIn** 标签页预览。

## 发布流程

1. 扫描卖点 → 批量规划（可选勾选英文平台）
2. 生成草稿 → 审阅 `x.md` / `linkedin.md`
3. **脱敏**客户名、金额、内部系统名
4. 手动复制到 X / LinkedIn 主号发布

## 调研 · 粘贴链接

调研区可粘贴 `x.com` / `twitter.com` / `linkedin.com` 帖子链接，作为 og 摘要样本（需页面可公开访问；登录墙可能抓不到正文）。

## 阶段 B（未做）

- X / LinkedIn API 半自动发布
- 英文关键词自动采样
- LLM 润色英文草稿
