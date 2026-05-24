# 微信公众号对标账号发现指南

Project Matrix **已接入 [mp-data-console](https://github.com/joshleeeeee/mp-data-console)**：在控制台勾选「公众号库」即可用本地正文库做调研采样。详见 [MP-DATA-CONSOLE.md](./MP-DATA-CONSOLE.md)。

你没有现成对标号时，可以按「**关键词 → 搜号 → 抓取入库 → Matrix 调研**」建立对标库。

## 推荐工具与仓库

| 工具 | 仓库 | 用途 |
|------|------|------|
| **mp-data-console** | [joshleeeeee/mp-data-console](https://github.com/joshleeeeee/mp-data-console) | **已接入 Matrix** · 扫码抓取正文入库 · REST 检索 · 亦提供 MCP |
| **WeRSS** | [wang-h/werss](https://github.com/wang-h/werss) | 订阅公众号 RSS，按热度/标签看更新，长期盯对标 |
| **wechat-download-api** | [tmwgsicp/wechat-download-api](https://github.com/tmwgsicp/wechat-download-api) | 按名称搜索公众号、拉历史文章 |
| **crawl-mcp** | [wutongci/crawl-mcp](https://github.com/wutongci/crawl-mcp) | 给定单篇 `mp.weixin.qq.com` 链接抓取正文（与 Matrix「粘贴链接」类似） |

## 建议工作流（与 Project Matrix 衔接）

1. **跑一遍 AI 爆款调研**（不勾 MCP 也可），从报告里拿 `aiTraffic` / `painPoint` 类关键词（如「飞书多维表对账」「数字化定制」）。
2. **搜号**  
   - 搜狗微信搜索：`https://weixin.sogou.com/weixin?type=1&query=你的关键词`  
   - 或本地跑 **mp-data-console**，用同一批关键词搜公众号名称与简介。
3. **筛选 5～10 个对标**  
   - 同垂直（B2B 数字化 / 多维表 / 交付案例）  
   - 近 30 天有更新、标题带痛点/结果数字  
   - 避免纯新闻搬运、与交付无关的泛科技号
4. **订阅监控**  
   - 在 **WeRSS** 里订阅这些号，每周扫一遍高阅读文章，把链接复制到 Matrix 控制台「粘贴对标链接」。
5. **分析**  
   - 勾选「公众号库 · mp-data-console」+ 可选「调研小号 MCP」+ 粘贴链接，样本合并后做爆款归因。

## Matrix 配置示例（限定对标号）

在 `project-matrix.config.json` 中：

```json
"benchmarkMpNames": ["某某数字化", "SaaS交付笔记"]
```

仅在这些已抓取公众号内搜关键词，避免库内无关文章干扰。

## 没有 MCP 时

- 公众号链接仍可通过 Matrix 的页面抓取得到标题与摘要；若正文不完整，在浏览器打开后把关键段落补进草稿。
- 小红书链接在未连 MCP 时仅 og 摘要；建议小号恢复后重跑或只粘贴已能打开的笔记链接。

## 合规提示

- 仅用于学习标题结构、叙事节奏，勿整篇搬运对标正文。  
- 发布前对客户名、金额、内部系统名打码。  
- 第三方抓取工具请遵守平台服务条款与本地法律。

## 下一步（可选）

- 在 `project-matrix.config.json` 里维护 `benchmarkAccounts.wechat: ["公众号名称", ...]`（若后续版本支持自动拉取，可直接读此列表）。  
- 将 WeRSS 导出的 OPML 或文章列表定期同步到本地，作为固定样本库。
