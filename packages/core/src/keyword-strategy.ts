import type { LlmConfig } from "./llm.js";
import { chatJson } from "./llm.js";
import type { ProjectBrief } from "./deep-scan.js";
import type { SellingPoint } from "./types.js";
import type { PlatformKeyword } from "./research-keywords.js";
import { sanitizeProductUnderstanding } from "./business-language.js";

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
  | "longTail"
  | "aiTraffic";

export interface ExpandedKeyword extends PlatformKeyword {
  category: KeywordCategory;
  /** 预估流量潜力：高/中/低（模型推断，非真实搜索量） */
  trafficHint?: string;
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x).trim()).filter(Boolean);
}

export function unwrapLlmRecord(
  raw: unknown,
  nestedKeys: string[] = []
): Record<string, unknown> {
  if (!raw || typeof raw !== "object") return {};
  let o = raw as Record<string, unknown>;
  for (const key of nestedKeys) {
    const inner = o[key];
    if (inner && typeof inner === "object") {
      o = inner as Record<string, unknown>;
    }
  }
  if (o.data && typeof o.data === "object") {
    o = o.data as Record<string, unknown>;
  }
  return o;
}

function parseProductUnderstanding(data: unknown): ProductUnderstanding {
  const o = unwrapLlmRecord(data, [
    "productUnderstanding",
    "understanding",
    "product",
    "result",
  ]);
  const oneLine =
    o.oneLinePitch ??
    o.pitch ??
    o.summary ??
    o["一句话"] ??
    o["产品定位"];
  return {
    oneLinePitch: String(oneLine ?? "").trim(),
    targetUsers: asStringArray(
      o.targetUsers ?? o.audience ?? o["目标用户"] ?? o.users
    ),
    corePainPoints: asStringArray(
      o.corePainPoints ?? o.painPoints ?? o["核心痛点"] ?? o.pains
    ),
    useScenarios: asStringArray(
      o.useScenarios ?? o.scenarios ?? o["使用场景"]
    ),
    coreCapabilities: asStringArray(
      o.coreCapabilities ?? o.capabilities ?? o["核心能力"]
    ),
    domainTags: asStringArray(o.domainTags ?? o.tags ?? o["能力域"]),
    contentAngle: String(
      o.contentAngle ?? o.angle ?? o["内容角度"] ?? o["内容定位"] ?? ""
    ).trim(),
    forbiddenTopics: asStringArray(
      o.forbiddenTopics ?? o.avoid ?? o["禁止话题"]
    ),
  };
}

export function buildFallbackProductUnderstanding(input: {
  brief: ProjectBrief;
  sellingPoints: SellingPoint[];
}): ProductUnderstanding {
  const { brief, sellingPoints } = input;
  const caps = sellingPoints
    .slice(0, 8)
    .map((s) => s.title)
    .filter(Boolean);
  const pains = sellingPoints
    .slice(0, 5)
    .map((s) => s.summary || s.title)
    .filter(Boolean);
  const desc =
    brief.description?.trim() ||
    brief.readmeFull.split("\n").find((l) => l.trim().length > 10)?.trim() ||
    "";
  return {
    oneLinePitch:
      desc.slice(0, 120) ||
      `${brief.name}：面向业务团队的飞书/多维表数字化能力（${caps[0] ?? "插件/对账"}）`,
    targetUsers: [
      "使用飞书多维表/插件的业务团队",
      "需要销售对账、财务核销的中小企业",
    ],
    corePainPoints:
      pains.length > 0
        ? pains
        : ["手工对账效率低", "多表数据不一致", "缺少可复用插件能力"],
    useScenarios: ["销售订单与收款对账", "采购订单与付款对账", "导出给财务复核"],
    coreCapabilities:
      caps.length > 0 ? caps : ["双模式对账", "字段映射", "日期区间", "结果导出"],
    domainTags: ["飞书", "多维表", "对账", "插件"],
    contentAngle: `用真实项目 ${brief.name} 讲清能力边界、适用场景与交付价值`,
    forbiddenTopics: ["无关第三方产品"],
  };
}

function isProductUnderstandingEmpty(pu: ProductUnderstanding): boolean {
  return (
    !pu.oneLinePitch &&
    pu.targetUsers.length === 0 &&
    pu.corePainPoints.length === 0 &&
    pu.coreCapabilities.length === 0
  );
}

function normalizeExpandedKeywords(raw: unknown): ExpandedKeyword[] {
  if (!Array.isArray(raw)) return [];
  const validCategories = new Set([
    "documented",
    "searchIntent",
    "painPoint",
    "scenario",
    "longTail",
    "aiTraffic",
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
    .filter((k) => k !== null) as ExpandedKeyword[];
}

/** 阶段 1：从材料归纳产品理解（功能、用户、痛点、场景） */
export async function analyzeProductUnderstanding(input: {
  llm: LlmConfig;
  brief: ProjectBrief;
  sellingPoints: SellingPoint[];
  compact?: boolean;
}): Promise<ProductUnderstanding> {
  const compact = input.compact === true;
  const raw = await chatJson<Record<string, unknown>>({
    llm: input.llm,
    system: `你是 B2B/SaaS 产品分析师，面向「业务负责人/财务」写自媒体选题，不是写给开发者。
根据项目材料输出产品理解 JSON。禁止在任意字段出现：API 路径、路由名、Docker、环境变量、npm、代码目录、GET/POST、技术栈列表。
corePainPoints / useScenarios / coreCapabilities 必须用业务语言（对账、字段映射、导出 Excel、试用次数等）。
材料可能不完整，可合理推断，但不得编造与材料明显矛盾的功能。
只输出 JSON。`,
    user: JSON.stringify({
      task: "全面理解当前项目是做什么的、卖给谁、解决什么痛点",
      projectRoot: input.brief.rootPath,
      projectName: input.brief.name,
      description: input.brief.description,
      readme: input.brief.readmeFull.slice(0, compact ? 4000 : 8000),
      docSnippets: compact
        ? input.brief.docSnippets.slice(0, 4)
        : input.brief.docSnippets,
      packageInfo: input.brief.packageInfo,
      capabilityHints: input.brief.capabilityHints.slice(0, compact ? 12 : 20),
      structureHints: compact
        ? input.brief.structureHints.slice(0, 8)
        : input.brief.structureHints,
      sellingPoints: input.sellingPoints.slice(0, compact ? 8 : 15),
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
  const parsed = parseProductUnderstanding(raw);
  if (isProductUnderstandingEmpty(parsed)) {
    return sanitizeProductUnderstanding(
      buildFallbackProductUnderstanding({
        brief: input.brief,
        sellingPoints: input.sellingPoints,
      })
    );
  }
  return sanitizeProductUnderstanding(parsed);
}

/** 阶段 2：基于产品理解，扩展高流量搜索词（含文档里没有的用户搜索表达） */
export async function expandTrafficKeywords(input: {
  llm: LlmConfig;
  brief: ProjectBrief;
  understanding: ProductUnderstanding;
  sellingPoints: SellingPoint[];
  compact?: boolean;
}): Promise<{ keywords: ExpandedKeyword[]; contentAngle: string }> {
  const compact = input.compact === true;
  const raw = await chatJson<Record<string, unknown>>({
    llm: input.llm,
    system: `你是小红书/公众号选题与 SEO 顾问，熟悉「用户会搜什么」而不是「产品文档写什么」。

内容商业目标：所有选题服务于「数字化产品定制」引流（在线表/多维表、程序开发、小程序、Web、API 对接等），面向中小企业主与业务负责人，强调可交付案例而非泛科技热点。

任务：为当前项目生成可搜索关键词。重要：
1. documented：材料里明确出现的词
2. searchIntent：文档可能没写，但目标用户会在小红书/微信搜的词（高流量口语、问题句）
3. painPoint：痛点型关键词
4. scenario：场景型
5. longTail：公众号长尾/教程向
6. aiTraffic：AI 推断的高流量垂直搜索表达（可不在 README 出现，须与产品领域一致）

禁止输出 productUnderstanding.forbiddenTopics 中的内容。
禁止输出项目文件夹名、仓库代号。
禁止输出与 domainTags/useScenarios 无关的行业词（如材料是飞书对账插件，不要外贸/跨境/装修/美妆等）。
禁止偏离 B2B 数字化交付场景的空泛热词（如纯 AI 概念炒作、与项目无关的副业暴富）。
aiTraffic 必须包含 domainTags 或 coreCapabilities 中的至少一个核心词（如 飞书、多维表、对账）。
只输出 JSON。`,
    user: JSON.stringify({
      projectRoot: input.brief.rootPath,
      productUnderstanding: input.understanding,
      capabilityHints: input.brief.capabilityHints.slice(0, compact ? 12 : 20),
      sellingPoints: input.sellingPoints.slice(0, compact ? 8 : 12).map((s) => ({
        title: s.title,
        summary: s.summary,
      })),
      rules: compact
        ? [
            "共 6～8 个小红书词：含 2 个 aiTraffic、2 个 searchIntent/painPoint、其余 scenario/documented",
            "1 个公众号 longTail",
            "每个词 reason + trafficHint（高/中/低）",
          ]
        : [
            "至少 8 个小红书关键词，其中 searchIntent+painPoint 不少于 5 个",
            "其中 3～5 个 category=aiTraffic（高流量垂直搜索词）",
            "至少 2 个公众号 longTail 关键词",
            "searchIntent/painPoint/aiTraffic 允许不在 README 原句中出现，但必须与产品理解一致",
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

  const o = unwrapLlmRecord(raw, ["result", "data", "keywordResult"]);
  const keywords = normalizeExpandedKeywords(
    o.keywords ?? o.keyword_list ?? o.search_keywords
  );
  const contentAngle = String(
    o.contentAngle ?? input.understanding.contentAngle ?? ""
  );

  return { keywords, contentAngle };
}

/** AI 补充 3～5 个垂直/高流量搜索词（不依赖文档原句） */
export async function generateSupplementalTrafficKeywords(input: {
  llm: LlmConfig;
  brief: ProjectBrief;
  understanding: ProductUnderstanding;
}): Promise<ExpandedKeyword[]> {
  const raw = await chatJson<Record<string, unknown>>({
    llm: input.llm,
    system: `你是小红书 SEO 顾问。根据产品理解，补充用户真实会搜、且流量较高的关键词。
这些词可以不在项目 README 里出现，但必须与产品领域一致。
禁止输出项目文件夹名、仓库代号、无意义缩写。
只输出 JSON。`,
    user: JSON.stringify({
      productUnderstanding: input.understanding,
      projectName: input.brief.name,
      rules: [
        "输出 3～5 个小红书关键词",
        "category 固定为 aiTraffic",
        "trafficHint 多为 高 或 中",
        "优先问题句、场景句、对比句，如「飞书多维表对账怎么做」",
        "不要输出与项目无关的泛词",
      ],
      outputShape: {
        keywords: [
          {
            term: "",
            platform: "xiaohongshu",
            category: "aiTraffic",
            reason: "AI 推断的高流量搜索表达",
            trafficHint: "高",
          },
        ],
      },
    }),
  });
  const o = unwrapLlmRecord(raw, ["result", "data"]);
  return normalizeExpandedKeywords(o.keywords ?? o.keyword_list).filter(
    (k) => k.category === "aiTraffic" || k.trafficHint
  ).map((k) => ({ ...k, category: "aiTraffic" as const }));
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

    const tags = understanding.domainTags.join(" ").toLowerCase();
    const caps = understanding.coreCapabilities.join(" ").toLowerCase();
    const pains = understanding.corePainPoints.join(" ").toLowerCase();
    const scenarios = understanding.useScenarios.join(" ").toLowerCase();
    const pool = `${domainCorpus}\n${tags}\n${caps}\n${pains}\n${scenarios}`;

    /** 常见 LLM 幻觉行业词：材料未提及则剔除 */
    const blockedUnlessInCorpus: Array<{ pattern: RegExp; need: RegExp }> = [
      { pattern: /外贸|跨境|出口|进口|单证|报关/, need: /外贸|跨境|出口|进口|单证|报关|进出口/ },
      { pattern: /装修|家装|全屋/, need: /装修|家装/ },
      { pattern: /美妆|护肤|穿搭/, need: /美妆|护肤|穿搭/ },
      { pattern: /探店|旅游|民宿/, need: /探店|旅游|民宿/ },
    ];
    for (const rule of blockedUnlessInCorpus) {
      if (rule.pattern.test(term) && !rule.need.test(pool)) return false;
    }

    const han = term.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
    const domainHit = han.filter((h) => pool.includes(h.toLowerCase()));

    // AI 高流量词：须与材料/产品理解有明确语义重叠，不能纯靠模型「联想行业」
    if (k.category === "aiTraffic") {
      if (domainHit.length >= 1) return true;
      if (tags.length > 0 && han.some((h) => tags.includes(h))) return true;
      return false;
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
