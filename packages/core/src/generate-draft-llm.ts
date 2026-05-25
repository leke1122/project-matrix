import type { CampaignBrief, GeneratedContent, PlatformId } from "./types.js";
import type { MatrixConfig } from "./config.js";
import { resolveLlmConfig, chatJson } from "./llm.js";
import { unwrapLlmRecord } from "./keyword-strategy.js";
import { isOverviewSellingPoint } from "./overview.js";
import type { ViralStructureReport } from "./research.js";
import {
  loadLatestViralResearch,
  pickTopResearchNotes,
} from "./load-viral-research.js";
import { synthesizeViralTitle, type ViralTitleBlueprint } from "./viral-title.js";

const PLATFORM_GUIDE: Record<
  Exclude<PlatformId, "douyin">,
  { name: string; maxTitle: number; maxBody: number; style: string }
> = {
  xiaohongshu: {
    name: "小红书",
    maxTitle: 20,
    maxBody: 980,
    style: "短段落、emoji 适量、口语、收藏向、评论引流",
  },
  wechat: {
    name: "微信公众号",
    maxTitle: 64,
    maxBody: 12000,
    style: "决策人可读、小标题、案例感、偏长文",
  },
  toutiao: {
    name: "头条",
    maxTitle: 30,
    maxBody: 4000,
    style: "标题直接、前三行抓痛点、适合搜索",
  },
  x: { name: "X", maxTitle: 80, maxBody: 1200, style: "English thread" },
  linkedin: {
    name: "LinkedIn",
    maxTitle: 120,
    maxBody: 3000,
    style: "English B2B case study",
  },
};

function buildResearchContext(report: ViralStructureReport): string {
  const topNotes = pickTopResearchNotes(report, 8);
  const pu = report.productUnderstanding;
  const lines: string[] = [
    `样本来源：${report.sampleSourceSummary ?? "—"}`,
    pu?.oneLinePitch ? `产品一句话：${pu.oneLinePitch}` : "",
    pu?.targetUsers?.length ? `目标用户：${pu.targetUsers.join("、")}` : "",
    pu?.corePainPoints?.length
      ? `核心痛点：${pu.corePainPoints.slice(0, 4).join("；")}`
      : "",
    report.rawLlmNotes ? `内容定位：${report.rawLlmNotes}` : "",
    "",
    "可复用爆款结构（调研归纳，抄结构不抄原文）：",
    `标题套路：${report.playbook?.titlePatterns?.slice(0, 4).join(" | ") || "—"}`,
    `开头钩子：${report.playbook?.openingHooks?.slice(0, 3).join(" | ") || "—"}`,
    `正文结构：${report.playbook?.bodyStructure?.slice(0, 5).join(" → ") || "—"}`,
    `引流：${report.playbook?.ctaPatterns?.slice(0, 3).join(" | ") || "—"}`,
    `标签：${report.playbook?.tagStrategy?.slice(0, 4).join(" | ") || "—"}`,
    `避免：${report.playbook?.avoid?.slice(0, 3).join(" | ") || "—"}`,
  ];
  const rp = report.replicationPlan;
  if (rp) {
    lines.push(
      "",
      `复刻建议形态：${rp.recommendedFormat}`,
      rp.rationale ? `理由：${rp.rationale}` : "",
      rp.titleFormulas?.length
        ? `标题公式：${rp.titleFormulas.slice(0, 4).join(" | ")}`
        : ""
    );
  }
  if (topNotes.length) {
    lines.push("", "高互动对标笔记（仅学结构，禁止照抄标题原文）：");
    for (const n of topNotes) {
      lines.push(
        `- [${n.keyword}] ${n.title}（赞${n.likes} 藏${n.collects}）`
      );
    }
  }
  const rv = report.redbookViral;
  if (rv?.available && rv.items?.length) {
    lines.push("", "redbook CLI 爆款拆解（结构参考）：");
    for (const item of rv.items.slice(0, 2)) {
      if (!item.output.startsWith("失败")) {
        lines.push(`--- ${item.command} ---\n${item.output.slice(0, 1200)}`);
      }
    }
  }
  return lines.filter(Boolean).join("\n");
}

export async function generateDraftWithResearchLlm(input: {
  brief: CampaignBrief;
  platform: PlatformId;
  config: MatrixConfig;
  research: ViralStructureReport;
}): Promise<(GeneratedContent & { titleBlueprint?: ViralTitleBlueprint }) | null> {
  if (input.platform === "douyin") return null;
  /** 英文平台仍用专用模板；调研驱动中文稿见 xiaohongshu/wechat/toutiao */
  if (input.platform === "x" || input.platform === "linkedin") return null;

  const llm = resolveLlmConfig(input.config);
  if (!llm.enabled || !llm.apiKey) return null;

  const guide = PLATFORM_GUIDE[input.platform];
  const { brief, research } = input;
  const overview = isOverviewSellingPoint(brief.sellingPoint);
  const projectName = brief.projectName ?? "本项目";
  const postType = overview ? "全功能概览（一篇讲完）" : `单点卖点：${brief.sellingPoint.title}`;

  let titleBlueprint: ViralTitleBlueprint | undefined;
  if (input.platform === "xiaohongshu") {
    titleBlueprint =
      (await synthesizeViralTitle({
        config: input.config,
        research: input.research,
        projectName,
        postType,
        platformName: guide.name,
        maxChars: guide.maxTitle,
        brandAudience: brief.brand.audience,
        productOneLine: input.research.productUnderstanding?.oneLinePitch,
      })) ?? undefined;
  }

  const raw = await chatJson<Record<string, unknown>>({
    llm,
    system: `你是 B2B 数字化产品内容顾问，为「${guide.name}」写发布草稿正文与标签。
读者是业务负责人、财务、运营——不是程序员。
严禁出现：API 路径、Docker、npm、环境变量、路由表、技术栈、代码仓库结构、GET/POST。
只写：痛点、场景、能带来的业务结果、怎么用、演示/领取方式。
必须结合「爆款调研报告」的正文结构（钩子→模块→引流），不得抄袭对标标题/正文原文。
${titleBlueprint ? `已定标题（勿改）：${titleBlueprint.chosen}` : ""}
输出 JSON：{ "title": string, "body": string, "tags": string[] }`,
    user: JSON.stringify({
      platform: guide.name,
      style: guide.style,
      limits: { titleMaxChars: guide.maxTitle, bodyMaxChars: guide.maxBody },
      fixedTitle: titleBlueprint?.chosen,
      titleBlueprint: titleBlueprint
        ? {
            chosen: titleBlueprint.chosen,
            candidates: titleBlueprint.candidates,
            structures: titleBlueprint.structures,
            rationale: titleBlueprint.rationale,
          }
        : undefined,
      postType,
      brand: {
        name: brief.brand.name,
        tone: brief.brand.tone,
        audience: brief.brand.audience,
      },
      projectName,
      sellingPointSummary: brief.sellingPoint.summary
        .replace(/共 \d+ 个能力模块[：:].+$/s, "")
        .replace(/`[^`]+`/g, "")
        .slice(0, 400),
      businessCapabilities: overview
        ? [
            "销售–收款 / 采购–付款 双模式对账",
            "字段映射、日期区间筛选",
            "对账结果导出 Excel/CSV",
            "试用次数与激活码",
          ]
        : brief.sellingPoint.evidence
            .map((e) => e.split(" — ")[0]?.trim())
            .filter((t) => t && !t.startsWith("/") && !t.startsWith("GET "))
            .slice(0, 6),
      viralResearchReport: buildResearchContext(research),
      requiredSections: [
        "【适合谁】",
        "【痛点/场景】",
        "【能解决什么】业务结果",
        "【怎么用/演示】",
        "【互动引流】评论关键词领资料",
        "文末 5～8 个话题标签",
      ],
      ctaKeyword: overview ? "对账" : brief.sellingPoint.title.slice(0, 6),
    }),
    temperature: 0.55,
  });

  const o = unwrapLlmRecord(raw, ["draft", "content", "result"]);
  const title = String(
    titleBlueprint?.chosen ?? o.title ?? ""
  ).trim();
  const body = String(o.body ?? "").trim();
  if (!title || !body) return null;

  const tags = Array.isArray(o.tags)
    ? o.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 8)
    : [];

  return {
    platform: input.platform,
    title: title.slice(0, guide.maxTitle),
    body: body.slice(0, guide.maxBody),
    tags,
    imagePaths: [],
    status: "draft",
    titleBlueprint,
  };
}

export async function tryGenerateDraftsWithResearch(input: {
  brief: CampaignBrief;
  platforms: PlatformId[];
  config: MatrixConfig;
  fallback: (platform: PlatformId) => GeneratedContent | undefined;
}): Promise<{
  contents: GeneratedContent[];
  usedLlm: boolean;
  researchUsed: boolean;
  note?: string;
}> {
  const useLlm = input.config.workflow?.useLlmForDrafts !== false;
  const llm = resolveLlmConfig(input.config);
  if (!useLlm || !llm.enabled || !llm.apiKey) {
    const contents: GeneratedContent[] = [];
    for (const p of input.platforms) {
      const c = input.fallback(p);
      if (c) contents.push(c);
    }
    return {
      contents,
      usedLlm: false,
      researchUsed: false,
      note: "未启用 LLM 草稿：使用系统模板生成",
    };
  }

  const research = await loadLatestViralResearch(input.brief.projectRoot);
  if (!research) {
    const contents: GeneratedContent[] = [];
    for (const p of input.platforms) {
      const c = input.fallback(p);
      if (c) contents.push(c);
    }
    return {
      contents,
      usedLlm: false,
      researchUsed: false,
      note: "未找到调研报告：请先「AI 爆款调研」，当前为模板草稿",
    };
  }

  const contents: GeneratedContent[] = [];
  const errors: string[] = [];

  for (const platform of input.platforms) {
    try {
      const draft = await generateDraftWithResearchLlm({
        brief: input.brief,
        platform,
        config: input.config,
        research,
      });
      if (draft) {
        contents.push(draft);
        continue;
      }
    } catch (e) {
      errors.push(
        `${platform}: ${e instanceof Error ? e.message : String(e)}`
      );
    }
    const fb = input.fallback(platform);
    if (fb) contents.push(fb);
  }

  return {
    contents,
    usedLlm: contents.some((c) => errors.length < input.platforms.length),
    researchUsed: true,
    note:
      errors.length > 0
        ? `部分平台 LLM 失败已回退模板：${errors.join("; ")}`
        : "已结合最新爆款调研报告由 AI 生成草稿",
  };
}
