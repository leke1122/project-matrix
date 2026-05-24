import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { CampaignBrief, GeneratedContent, PlatformId } from "./types.js";
import { isOverviewSellingPoint } from "./overview.js";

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

function xhsOverviewTemplate(brief: CampaignBrief): GeneratedContent {
  const { sellingPoint, brand } = brief;
  const projectName = brief.projectName ?? path.basename(brief.projectRoot);
  const modules = sellingPoint.evidence.slice(0, 10);

  const title = `一篇讲完｜${projectName} 全功能`;
  const body = `【适合谁】${brand.audience}

【系统定位】
${sellingPoint.summary}

【功能地图】
${modules.map((m) => `✅ ${m}`).join("\n")}

【为什么值得单独写一篇总览】
- 客户沟通时先讲全貌，再拆模块演示，成交更快
- 一条内容覆盖完整能力，适合收藏转发给决策人

【交付亮点】
${brand.tone} · 真实项目 ${projectName} 落地经验

【互动】
评论「全功能」领取模块清单 / 演示说明。

#数字化 #系统交付 #${projectName.slice(0, 8)}`;

  return {
    platform: "xiaohongshu",
    title: title.slice(0, 20),
    body: body.slice(0, 980),
    tags: ["全功能概览", "数字化交付", projectName.slice(0, 10)],
    imagePaths: [],
    status: "draft",
  };
}

function wechatOverviewTemplate(brief: CampaignBrief): GeneratedContent {
  const { sellingPoint, brand } = brief;
  const projectName = brief.projectName ?? path.basename(brief.projectRoot);
  const title = `《${projectName} 全功能拆解》：给决策人的一篇总览`;

  const sections = sellingPoint.evidence
    .map((line, i) => {
      const [head, ...rest] = line.split(" — ");
      const detail = rest.join(" — ") || "详见项目 README 与演示环境。";
      return `### ${i + 1}. ${head}\n${detail}`;
    })
    .join("\n\n");

  const body = `> _${brand.tone}_

## 为什么要写「全功能概览」
很多团队在选型阶段需要的不是某一个按钮，而是**整套能力是否覆盖业务闭环**。这篇把 ${projectName} 的能力一次讲清，方便你内部分享或发给客户。

## 系统一句话
${sellingPoint.summary}

## 能力模块总览
${sections}

## 实施与验收建议
1. 按岗位拆权限，避免「人人能改表」
2. 用 Mock/演示数据先对齐流程，再导真实数据
3. 移动端 + 导出纳入验收，避免上线后返工

## 下一步
如需按行业裁剪模块优先级，留言 **行业 + 人数规模**，我可帮你排一版演示顺序。

---
_${brand.name} · 项目交付笔记_`;

  return {
    platform: "wechat",
    title,
    body,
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

function resolveGenerator(
  platform: PlatformId,
  brief: CampaignBrief
): ((b: CampaignBrief) => GeneratedContent) | undefined {
  const overview = isOverviewSellingPoint(brief.sellingPoint);
  if (platform === "xiaohongshu") {
    return overview ? xhsOverviewTemplate : xhsTemplate;
  }
  if (platform === "wechat") {
    return overview ? wechatOverviewTemplate : wechatTemplate;
  }
  return generators[platform];
}

export async function generateCampaignArtifacts(
  brief: CampaignBrief,
  outputDir: string
): Promise<GeneratedContent[]> {
  const contents: GeneratedContent[] = [];
  for (const platform of brief.platforms) {
    const gen = resolveGenerator(platform, brief);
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
      `**卖点**: ${brief.sellingPoint.title}${brief.sellingPoint.kind === "overview" ? "（全功能概览）" : ""}`,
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
