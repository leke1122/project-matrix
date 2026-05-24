import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CampaignBrief, GeneratedContent, PlatformId } from "./types.js";

function xhsTemplate(brief: CampaignBrief): GeneratedContent {
  const { sellingPoint, brand } = brief;
  const projectName = brief.projectName ?? path.basename(brief.projectRoot);

  const title = `${sellingPoint.title}｜${projectName} 实战拆解`;
  const body = `【痛点】很多团队在 ${brand.audience} 场景里，${sellingPoint.title} 往往靠 Excel/群聊硬扛。

【这一点的价值】
${sellingPoint.summary}

【我们怎么做的】
基于 ${projectName} 的真实交付：
${sellingPoint.evidence.map((e) => `· ${e}`).join("\n")}

【适合谁】
${brand.audience}

【下一步】
评论「${sellingPoint.title.slice(0, 6)}」领取字段清单 / 演示账号说明。

#数字化 #多维表 #自由职业交付`;

  return {
    platform: "xiaohongshu",
    title: title.slice(0, 20),
    body: body.slice(0, 980),
    tags: ["WPS多维表", "数字化定制", sellingPoint.title.slice(0, 10)],
    imagePaths: [],
    status: "draft",
  };
}

function wechatTemplate(brief: CampaignBrief): GeneratedContent {
  const { sellingPoint, brand } = brief;
  const title = `《${sellingPoint.title}》：${brand.name} 项目交付笔记`;
  const body = `> _tone: ${brand.tone}_

## 为什么写这一篇
在帮客户做数字化系统时，「${sellingPoint.title}」是最容易翻车、也最能体现专业度的一环。

## 核心结论
${sellingPoint.summary}

## 实施要点
${sellingPoint.evidence.map((e, i) => `${i + 1}. ${e}`).join("\n")}

## 可复用清单
- 字段/权限是否覆盖真实岗位
- 是否有 Mock 演示降低沟通成本
- 导出与移动端是否纳入验收

---
如需同类方案评估，留言你的行业 + 人数规模。`;

  return {
    platform: "wechat",
    title,
    body,
    imagePaths: [],
    status: "draft",
  };
}

const generators: Record<
  PlatformId,
  ((brief: CampaignBrief) => GeneratedContent) | undefined
> = {
  xiaohongshu: xhsTemplate,
  wechat: wechatTemplate,
  douyin: undefined,
  x: undefined,
};

export async function generateCampaignArtifacts(
  brief: CampaignBrief,
  outputDir: string
): Promise<GeneratedContent[]> {
  const contents: GeneratedContent[] = [];
  for (const platform of brief.platforms) {
    const gen = generators[platform];
    if (!gen) continue;
    contents.push(gen(brief));
  }

  const dir = path.join(outputDir, brief.campaignId);
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, "brief.json"),
    JSON.stringify(brief, null, 2),
    "utf-8"
  );
  for (const c of contents) {
    await writeFile(
      path.join(dir, `${c.platform}.md`),
      `# ${c.title}\n\n${c.body}\n`,
      "utf-8"
    );
  }
  await writeFile(
    path.join(dir, "PREVIEW.md"),
    [
      `# Campaign ${brief.campaignId}`,
      ``,
      `**卖点**: ${brief.sellingPoint.title}`,
      ``,
      ...contents.map(
        (c) =>
          `## ${c.platform}\n\n**标题**: ${c.title}\n\n${c.body.slice(0, 400)}...\n`
      ),
      ``,
      `> 半自动模式：确认后执行 \`matrix publish --campaign ${brief.campaignId}\``,
    ].join("\n"),
    "utf-8"
  );

  return contents;
}
