import type { LlmConfig } from "./llm.js";
import { chatJson } from "./llm.js";
import type { ProjectBrief } from "./deep-scan.js";
import type { SellingPoint } from "./types.js";
import type { PlatformKeyword } from "./research-keywords.js";

export interface ProductUnderstanding {
  oneLinePitch: string;
  targetUsers: string[];
  corePainPoints: string[];
  useScenarios: string[];
  coreCapabilities: string[];
  /** 内容域标签，用于约束扩展关键词范围，如 飞书、多维表、财务 */
  domainTags: string[];
  contentAngle: string;
  /** 明确不应出现的无关产品/话题 */
  forbiddenTopics: string[];
}

export type KeywordCategory =
  | "documented"
  | "searchIntent"
  | "painPoint"
  | "scenario"
  | "longTail";

export interface ExpandedKeyword extends PlatformKeyword {
  category: KeywordCategory;
  /** 预估流量潜力：高/中/低（模型推断，非真实搜索量） */
  trafficHint?: string;
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x).trim()).filter(Boolean);
}

function parseProductUnderstanding(data: unknown): ProductUnderstanding {
  const o =
    data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  return {
    oneLinePitch: String(o.oneLinePitch ?? o.pitch ?? o.summary ?? ""),
    targetUsers: asStringArray(o.targetUsers ?? o.audience),
    corePainPoints: asStringArray(o.corePainPoints ?? o.painPoints),
    useScenarios: asStringArray(o.useScenarios ?? o.scenarios),
    coreCapabilities: asStringArray(o.coreCapabilities ?? o.capabilities),
    domainTags: asStringArray(o.domainTags ?? o.tags),
    contentAngle: String(o.contentAngle ?? o.angle ?? ""),
    forbiddenTopics: asStringArray(o.forbiddenTopics ?? o.avoid),
  };
}

function normalizeExpandedKeywords(raw: unknown): ExpandedKeyword[] {
  if (!Array.isArray(raw)) return [];
  const validCategories = new Set([
    "documented",
    "searchIntent",
    "painPoint",
    "scenario",
    "longTail",
  ]);

  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const o = item as Record<string, unknown>;
      const term = String(o.term ?? o.keyword ?? "").trim();
      if (!term) return null;
      const platformRaw = String(o.platform ?? "xiaohongshu");
      const platform: PlatformKeyword["platform"] = [
        "xiaohongshu",
        "wechat",
        "douyin",
      ].includes(platformRaw)
        ? (platformRaw as PlatformKeyword["platform"])
        : "xiaohongshu";
      const catRaw = String(o.category ?? "searchIntent");
      const category = validCategories.has(catRaw)
        ? (catRaw as KeywordCategory)
        : "searchIntent";
      return {
        term: term.slice(0, 40),
        platform,
        reason: String(o.reason ?? o.rationale ?? ""),
        category,
        trafficHint: String(o.trafficHint ?? o.traffic ?? "").slice(0, 20) || undefined,
      };
    })
    .filter((k): k is ExpandedKeyword => k !== null);
}

/** 阶段 1：从材料归纳产品理解（功能、用户、痛点、场景） */
export async function analyzeProductUnderstanding(input: {
  llm: LlmConfig;
  brief: ProjectBrief;
  sellingPoints: SellingPoint[];
}): Promise<ProductUnderstanding> {
  const raw = await chatJson<Record<string, unknown>>({
    llm: input.llm,
    system: `你是 B2B/SaaS 产品分析师。根据项目文件夹材料，输出完整产品理解 JSON。
材料可能不完整，请合理推断，但不得编造与材料明显矛盾的功能。
只输出 JSON。`,
    user: JSON.stringify({
      task: "全面理解当前项目是做什么的、卖给谁、解决什么痛点",
      projectRoot: input.brief.rootPath,
      projectName: input.brief.name,
      description: input.brief.description,
      readme: input.brief.readmeFull.slice(0, 8000),
      docSnippets: input.brief.docSnippets,
      packageInfo: input.brief.packageInfo,
      capabilityHints: input.brief.capabilityHints,
      structureHints: input.brief.structureHints,
      sellingPoints: input.sellingPoints.slice(0, 15),
      outputShape: {
        oneLinePitch: "一句话产品定位",
        targetUsers: ["目标用户1"],
        corePainPoints: ["用户痛点（业务语言）"],
        useScenarios: ["使用场景"],
        coreCapabilities: ["核心能力"],
        domainTags: ["行业/平台标签，如飞书、多维表、财务"],
        contentAngle: "自媒体内容角度",
        forbiddenTopics: ["与该项目无关、不应出现的词或产品"],
      },
    }),
  });
  return parseProductUnderstanding(raw);
}

/** 阶段 2：基于产品理解，扩展高流量搜索词（含文档里没有的用户搜索表达） */
export async function expandTrafficKeywords(input: {
  llm: LlmConfig;
  brief: ProjectBrief;
  understanding: ProductUnderstanding;
  sellingPoints: SellingPoint[];
}): Promise<{ keywords: ExpandedKeyword[]; contentAngle: string }> {
  const raw = await chatJson<Record<string, unknown>>({
    llm: input.llm,
    system: `你是小红书/公众号选题与 SEO 顾问，熟悉「用户会搜什么」而不是「产品文档写什么」。

任务：为当前项目生成可搜索关键词。重要：
1. documented：材料里明确出现的词
2. searchIntent：文档可能没写，但目标用户会在小红书/微信搜的词（高流量口语、问题句）
3. painPoint：痛点型关键词（如「多维表对账太麻烦」）
4. scenario：场景型（如「工程公司财务对账」）
5. longTail：公众号长尾/教程向

禁止输出 productUnderstanding.forbiddenTopics 中的内容。
禁止输出与 domainTags/coreCapabilities 无关的其他产品（如材料是飞书插件就不要 WPS 词）。

只输出 JSON。`,
    user: JSON.stringify({
      projectRoot: input.brief.rootPath,
      productUnderstanding: input.understanding,
      capabilityHints: input.brief.capabilityHints.slice(0, 20),
      sellingPoints: input.sellingPoints.slice(0, 12).map((s) => ({
        title: s.title,
        summary: s.summary,
      })),
      rules: [
        "至少 8 个小红书关键词，其中 searchIntent+painPoint 不少于 5 个",
        "至少 2 个公众号 longTail 关键词",
        "searchIntent/painPoint 允许不在 README 原句中出现，但必须与产品理解一致",
        "每个词给出 reason 和 trafficHint（高/中/低，基于经验推断）",
        "优先短词、可搜索、真实用户语言，不要黑话堆砌",
      ],
      outputShape: {
        contentAngle: "一句话",
        keywords: [
          {
            term: "",
            platform: "xiaohongshu",
            category: "searchIntent",
            reason: "",
            trafficHint: "高",
          },
        ],
      },
    }),
  });

  const o =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const keywords = normalizeExpandedKeywords(o.keywords ?? o.keyword_list);
  const contentAngle = String(
    o.contentAngle ?? input.understanding.contentAngle ?? ""
  );

  return { keywords, contentAngle };
}

/** 用产品理解约束关键词，允许 searchIntent 类扩展词 */
export function filterKeywordsByUnderstanding(
  keywords: ExpandedKeyword[],
  understanding: ProductUnderstanding,
  brief: ProjectBrief
): ExpandedKeyword[] {
  const domainCorpus = [
    brief.name,
    brief.description,
    brief.readmeFull,
    ...brief.docSnippets.map((d) => d.excerpt),
    ...understanding.domainTags,
    ...understanding.coreCapabilities,
    ...understanding.corePainPoints,
    ...understanding.useScenarios,
    ...understanding.targetUsers,
    ...brief.capabilityHints,
  ]
    .join("\n")
    .toLowerCase();

  const forbidden = understanding.forbiddenTopics.map((t) => t.toLowerCase());

  return keywords.filter((k) => {
    const term = k.term.trim();
    if (!term) return false;

    for (const f of forbidden) {
      if (f && term.toLowerCase().includes(f)) return false;
    }

    // documented 必须在材料中有依据
    if (k.category === "documented") {
      return (
        domainCorpus.includes(term.toLowerCase()) ||
        [...term.matchAll(/[\u4e00-\u9fff]{2,}/g)]
          .map((m) => m[0])
          .some((h) => domainCorpus.includes(h.toLowerCase()))
      );
    }

    // 扩展类：至少与 domainTags 或 coreCapabilities 有语义关联
    const tags = understanding.domainTags.join(" ").toLowerCase();
    const caps = understanding.coreCapabilities.join(" ").toLowerCase();
    const pains = understanding.corePainPoints.join(" ").toLowerCase();
    const pool = `${domainCorpus}\n${tags}\n${caps}\n${pains}`;

    const han = term.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
    if (han.some((h) => pool.includes(h.toLowerCase()))) return true;

    const en = term.match(/[a-z0-9]{3,}/gi) ?? [];
    if (en.some((w) => pool.includes(w.toLowerCase()))) return true;

    // Pain/scenario 类：允许与 painPoints 场景相关
    if (k.category === "painPoint" || k.category === "scenario") {
      return pains.length > 0 || tags.length > 0;
    }

    return false;
  });
}

export function expandedToPlatformKeywords(
  keywords: ExpandedKeyword[]
): PlatformKeyword[] {
  return keywords.map(({ term, platform, reason }) => ({
    term,
    platform,
    reason,
  }));
}
