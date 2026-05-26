import { mkdir, writeFile, readdir, stat, readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { CampaignBrief, GeneratedContent, PlatformId } from "./types.js";
import type { MatrixConfig } from "./config.js";
import { resolveEnglishGenerator } from "./generate-en.js";
import { isOverviewSellingPoint } from "./overview.js";
import { tryGenerateDraftsWithResearch, normalizeDraftBody } from "./generate-draft-llm.js";
import { deepScanProject } from "./deep-scan.js";
import {
  buildScreenshotGuideTemplate,
  enhanceScreenshotGuideWithLlm,
} from "./screenshot-guide.js";
import type { ReplicationPlan } from "./viral-attribution.js";

const XHS_ROUTE_LABELS: Record<string, string> = {
  "/reconciliation-plugin": "侧栏对账主界面（销售–收款 / 采购–付款）",
  "/admin/activation-codes": "激活码管理（试用配额）",
  "/legal/privacy": "隐私政策",
  "/legal/terms": "服务条款",
  "GET /api/health": "服务健康检查",
  本地开发: "本地一键启动",
  环境变量: "环境配置（含管理密钥）",
  路由说明: "接口与页面对照",
  Docker: "Docker 一键部署",
  文档: "上架与合规文档",
  飞书插件中心提报版前端: "飞书插件市场上架包",
  技术栈: "技术栈说明",
};

function humanizeOverviewModule(line: string): string {
  const [head, ...rest] = line.split(" — ");
  const title = head.trim();
  const detail = rest.join(" — ").trim();
  if (title.startsWith("/") || title.startsWith("GET ")) {
    const label = XHS_ROUTE_LABELS[title] ?? `能力：${title.replace(/^\//, "")}`;
    return detail && !detail.startsWith("|") && detail.length < 48
      ? `${label}（${detail.slice(0, 40)}）`
      : label;
  }
  if (/^`?\/?[a-z]/.test(title) && title.length < 40) {
    return detail ? `${title} — ${detail.slice(0, 36)}` : title;
  }
  if (detail.length > 50 || detail.includes("|") || detail.includes("npm install")) {
    return title;
  }
  return detail ? `${title} — ${detail}` : title;
}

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
  const modules = sellingPoint.evidence
    .slice(0, 8)
    .map(humanizeOverviewModule)
    .filter((m) => m.length > 2);

  const summaryForPost = sellingPoint.summary
    .replace(/共 \d+ 个能力模块[：:].+$/s, "")
    .replace(/`[^`]+`/g, "")
    .slice(0, 280)
    .trim();

  const title = `一篇讲完｜${projectName} 飞书对账插件`;
  const body = `【适合谁】${brand.audience}

【你在解决什么】
销售/采购对账还在 Excel 里拉表？字段对不上、月底一团糟？

【一句话】
${summaryForPost || "飞书多维表侧栏对账插件：双模式对账、字段映射、按日期筛选、结果导出。"}

【能做什么（给业务看）】
${modules.map((m) => `✅ ${m}`).join("\n")}

【为什么值得收藏这篇】
- 先给老板/财务看全貌，再约 15 分钟演示单个场景
- 销售–收款、采购–付款分开对，比一张万能表更清晰

【交付亮点】
${brand.tone} · ${projectName} 真实落地（界面可演示、可导出）

【互动】
评论「对账」领：字段映射清单 + 演示路径说明。

#飞书多维表 #对账 #财务工具 #中小企业 #插件`;

  return {
    platform: "xiaohongshu",
    title: title.slice(0, 20),
    body: body.slice(0, 980),
    tags: ["飞书多维表", "对账", "财务", projectName.slice(0, 10)],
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

function toutiaoTemplate(brief: CampaignBrief): GeneratedContent {
  const { sellingPoint, brand } = brief;
  const projectName = brief.projectName ?? path.basename(brief.projectRoot);
  const title = `${sellingPoint.title}｜${projectName} 数字化交付实录`;

  const body = `【导语】
在 ${brand.audience} 场景里，「${sellingPoint.title}」往往是选型时最关心的问题之一。这篇用真实项目 ${projectName} 讲清楚做法与结果（客户信息已打码）。

【核心结论】
${sellingPoint.summary}

【项目背景】
${brand.tone} · 面向需要可落地、可验收的数字化交付团队。

【实施要点】
${sellingPoint.evidence.map((e, i) => `${i + 1}. ${e}`).join("\n")}

【Before / After】
- 前：Excel/群聊/多系统来回拷数据，沟通成本高
- 后：统一入口、权限清晰、导出与移动端纳入验收

【适合谁】
${brand.audience}

【下一步】
评论区留言「${sellingPoint.title.slice(0, 6)}」或私信，领取字段清单 / 演示说明。

#数字化 #B2B #${projectName.slice(0, 8)}`;

  return {
    platform: "toutiao",
    title: title.slice(0, 30),
    body,
    imagePaths: [],
    status: "draft",
  };
}

function toutiaoOverviewTemplate(brief: CampaignBrief): GeneratedContent {
  const { sellingPoint, brand } = brief;
  const projectName = brief.projectName ?? path.basename(brief.projectRoot);
  const title = `${projectName} 全功能拆解：给决策人的一篇总览`;

  const sections = sellingPoint.evidence
    .map((line, i) => {
      const [head, ...rest] = line.split(" — ");
      const detail = rest.join(" — ") || "详见项目 README 与演示环境。";
      return `${i + 1}. ${head}\n${detail}`;
    })
    .join("\n\n");

  const body = `【为什么要写这篇】
很多团队在选型阶段需要的不是某一个按钮，而是整套能力是否覆盖业务闭环。这篇把 ${projectName} 的能力一次讲清。

【系统一句话】
${sellingPoint.summary}

【能力模块总览】
${sections}

【实施与验收建议】
1. 按岗位拆权限，避免「人人能改表」
2. 用 Mock/演示数据先对齐流程，再导真实数据
3. 移动端 + 导出纳入验收，避免上线后返工

【适合谁】
${brand.audience}

【互动】
留言 **行业 + 人数规模**，我可帮你排一版演示顺序。

#数字化交付 #${projectName.slice(0, 8)}`;

  return {
    platform: "toutiao",
    title: title.slice(0, 30),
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
  toutiao: toutiaoTemplate,
  douyin: undefined,
  x: undefined,
  linkedin: undefined,
  facebook: undefined,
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
  if (platform === "toutiao") {
    return overview ? toutiaoOverviewTemplate : toutiaoTemplate;
  }
  if (platform === "x" || platform === "linkedin" || platform === "facebook") {
    return resolveEnglishGenerator(platform, brief);
  }
  return generators[platform];
}

async function loadLatestReplicationPlan(
  projectRoot: string
): Promise<ReplicationPlan | undefined> {
  const dir = path.join(projectRoot, ".project-matrix", "research");
  if (!existsSync(dir)) return undefined;
  try {
    const files = (await readdir(dir)).filter((f) => /^viral-.*\.json$/i.test(f));
    if (!files.length) return undefined;
    let latest = files[0];
    let latestTime = 0;
    for (const f of files) {
      const st = await stat(path.join(dir, f));
      if (st.mtimeMs > latestTime) {
        latestTime = st.mtimeMs;
        latest = f;
      }
    }
    const raw = JSON.parse(
      await readFile(path.join(dir, latest), "utf-8")
    ) as { replicationPlan?: ReplicationPlan };
    return raw.replicationPlan;
  } catch {
    return undefined;
  }
}

export async function generateCampaignArtifacts(
  brief: CampaignBrief,
  outputDir: string,
  options?: { config?: MatrixConfig }
): Promise<GeneratedContent[]> {
  const platforms = brief.platforms;
  const draftResult = options?.config
    ? await tryGenerateDraftsWithResearch({
        brief,
        platforms,
        config: options.config,
        fallback: (platform) => {
          const gen = resolveGenerator(platform, brief);
          return gen ? gen(brief) : undefined;
        },
      })
    : {
        contents: platforms
          .map((p) => {
            const gen = resolveGenerator(p, brief);
            return gen ? gen(brief) : null;
          })
          .filter((c): c is GeneratedContent => c !== null),
        usedLlm: false,
        researchUsed: false,
      };

  const contents = draftResult.contents;
  let draftGenerationNote = draftResult.note ?? "";

  const dir = outputDir;
  await mkdir(dir, { recursive: true });

  let screenshotMarkdown = "";
  try {
    const projectBrief = await deepScanProject(brief.projectRoot);
    const replicationPlan = await loadLatestReplicationPlan(brief.projectRoot);
    const template = buildScreenshotGuideTemplate({
      projectName: brief.projectName ?? path.basename(brief.projectRoot),
      sellingPoint: brief.sellingPoint,
      brief: projectBrief,
      screenshotUrls: brief.assetHints.screenshotUrls,
      replicationPlan,
    });
    screenshotMarkdown = template.markdown;
    if (options?.config) {
      screenshotMarkdown = await enhanceScreenshotGuideWithLlm({
        config: options.config,
        projectName: brief.projectName ?? path.basename(brief.projectRoot),
        sellingPoint: brief.sellingPoint,
        brief: projectBrief,
        templateMarkdown: template.markdown,
      });
    }
    await writeFile(path.join(dir, "screenshots.md"), screenshotMarkdown, "utf-8");
  } catch {
    /* 截图指引为增强项，失败不阻断草稿 */
  }

  await writeFile(
    path.join(dir, "brief.json"),
    JSON.stringify(brief, null, 2),
    "utf-8"
  );
  for (const c of contents) {
    const bp = (c as GeneratedContent & { titleBlueprint?: unknown }).titleBlueprint;
    if (bp && c.platform === "xiaohongshu") {
      await writeFile(
        path.join(dir, "title-blueprint.json"),
        JSON.stringify(bp, null, 2),
        "utf-8"
      );
      draftGenerationNote += ` 小红书标题已按调研爆款结构生成，见 title-blueprint.json。`;
    }
    const { titleBlueprint: _tb, ...rest } = c as GeneratedContent & {
      titleBlueprint?: unknown;
    };
    const bodyText = normalizeDraftBody(rest.body);
    await writeFile(
      path.join(dir, `${rest.platform}.md`),
      `# ${rest.title}\n\n${bodyText}\n`,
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
      ...contents.map((c) => {
        const bodyText = normalizeDraftBody(c.body);
        return `## ${c.platform}\n\n**标题**: ${c.title}\n\n${bodyText.slice(0, 400)}...\n`;
      }),
      screenshotMarkdown
        ? [
            ``,
            `## 配图 / 截图指引`,
            ``,
            screenshotMarkdown.split("\n").slice(2).join("\n").slice(0, 2000),
            ``,
            `> 完整清单见同目录 \`screenshots.md\``,
          ].join("\n")
        : "",
      ``,
      `> 半自动模式：确认后执行 \`matrix publish --campaign ${brief.campaignId}\`；头条请复制 toutiao.md 到主号后台发布。`,
      brief.platforms.some((p) => p === "x" || p === "linkedin" || p === "facebook")
        ? `> 海外平台草稿（x.md / linkedin.md / facebook.md）：请手动复制发布；发布前请脱敏。`
        : "",
      draftGenerationNote
        ? `> ${draftGenerationNote}`
        : "",
    ].join("\n"),
    "utf-8"
  );

  return contents;
}
