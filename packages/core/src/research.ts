import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { MatrixConfig } from "./config.js";
import {
  resolveXhsResearchMcpUrl,
  resolveResearchRuntimeOptions,
  getMpDataConsoleResearchMode,
  resolveMpDataConsoleApiUrl,
} from "./config.js";
import { resolveLlmConfig, chatJson } from "./llm.js";
import { scanProject } from "./scan.js";
import {
  probeXhsMcp,
  searchXiaohongshuNotes,
  enrichXhsNoteDetail,
  type XhsSearchNote,
} from "./adapters/xhs-search.js";
import {
  validateRedbookTopics,
  type RedbookTopicValidationResult,
} from "./adapters/redbook-topics.js";
import { formatXhsNoteTypeLabel } from "./adapters/xhs-note-meta.js";
import { searchKeywordsInBatches } from "./adapters/xhs-session.js";
import {
  analyzeResearchCombined,
  type ReplicationPlan,
  type ViralNoteInsight,
} from "./viral-attribution.js";
import { fetchManualResearchSamples } from "./adapters/manual-samples.js";
import {
  fetchMpDataResearchSamples,
  probeMpDataConsole,
} from "./adapters/mp-data-console.js";
import { enrichNotesWithRedbookViral } from "./adapters/redbook-viral.js";
import { pickTopResearchNotes } from "./load-viral-research.js";
import {
  buildScreenshotGuideTemplate,
  enhanceScreenshotGuideWithLlm,
  type ScreenshotShot,
} from "./screenshot-guide.js";
import {
  sanitizeProductUnderstanding,
  sellingPointHasTechnicalEvidence,
} from "./business-language.js";

import { deepScanProject } from "./deep-scan.js";
import {
  analyzeProductUnderstanding,
  expandTrafficKeywords,
  filterKeywordsByUnderstanding,
  expandedToPlatformKeywords,
  type ExpandedKeyword,
  type ProductUnderstanding,
  unwrapLlmRecord,
} from "./keyword-strategy.js";
import {
  extractSeedKeywords,
  mergeKeywords,
  filterOutProjectFolderNames,
  type PlatformKeyword,
} from "./research-keywords.js";
import {
  buildExpertProjectBrief,
  buildExpertSellingPoint,
  buildExpertScenarioContext,
  formatExpertSolutionMarkdown,
  synthesizeExpertSolution,
  type ExpertSolutionPlan,
} from "./expert-scenario.js";
import {
  buildExpertLlmSystemPrefix,
  resolveExpertBrand,
} from "./expert-persona.js";
import {
  fetchWebResearchSamples,
  getWebSearchConfig,
  resolveResearchSources,
  webItemsToResearchNotes,
} from "./adapters/web-research.js";
import {
  buildExpertImageGuideTemplate,
  enhanceExpertImageGuideWithLlm,
} from "./expert-image-guide.js";
import {
  executeDeepResearch,
  getDeepResearchConfig,
  type DeepResearchPlan,
  type DeepResearchResult,
} from "./deep-research.js";
import {
  type IndustryReport,
  formatIndustryReportMarkdown,
  formatIndustryReportBrief,
} from "./industry-report.js";
import {
  generateContentMediaPack,
  formatContentMediaPackMarkdown,
  type ContentMediaPack,
} from "./content-media-pack.js";
import {
  toolEvaluationToResearchNotes,
  type ToolKnowledgeEvaluation,
} from "./tool-knowledge-base.js";

function filterExpandedFolderNames(
  keywords: ExpandedKeyword[],
  projectRoot: string
): ExpandedKeyword[] {
  const allowed = new Set(
    filterOutProjectFolderNames(
      keywords.map((k) => ({
        term: k.term,
        platform: k.platform,
        reason: k.reason,
      })),
      projectRoot
    ).map((k) => k.term.trim().toLowerCase())
  );
  return keywords.filter((k) => allowed.has(k.term.trim().toLowerCase()));
}

export type { PlatformKeyword };

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x).trim()).filter(Boolean);
}

function normalizeKeywords(raw: unknown): PlatformKeyword[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const o = item as Record<string, unknown>;
      const term = String(o.term ?? o.keyword ?? o.word ?? "").trim();
      if (!term) return null;
      const platformRaw = String(o.platform ?? "xiaohongshu");
      const platform: PlatformKeyword["platform"] = [
        "xiaohongshu",
        "wechat",
        "douyin",
      ].includes(platformRaw)
        ? (platformRaw as PlatformKeyword["platform"])
        : "xiaohongshu";
      return {
        term,
        platform,
        reason: String(o.reason ?? o.rationale ?? ""),
      };
    })
    .filter((k): k is PlatformKeyword => k !== null);
}

function parseKeywordLlmPayload(
  data: unknown,
  fallbackSellingPoints: { title: string }[]
): { keywords: PlatformKeyword[]; contentAngle: string } {
  const o =
    data && typeof data === "object" ? (data as Record<string, unknown>) : {};

  let keywords = normalizeKeywords(
    o.keywords ?? o.keyword_list ?? o.search_keywords
  );
  if (keywords.length === 0) {
    keywords = normalizeKeywords(o.data);
  }

  if (keywords.length === 0 && fallbackSellingPoints.length > 0) {
    keywords = fallbackSellingPoints.slice(0, 6).map((sp) => ({
      term: sp.title.slice(0, 20),
      platform: "xiaohongshu" as const,
      reason: "AI 未返回关键词，已从项目卖点自动补充",
    }));
  }

  return {
    keywords,
    contentAngle: String(
      o.contentAngle ?? o.content_angle ?? o.angle ?? o.summary ?? ""
    ),
  };
}

function normalizePlaybook(
  raw: unknown
): ViralStructureReport["playbook"] {
  const o =
    raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  return {
    titlePatterns: asStringArray(o.titlePatterns ?? o.titles),
    openingHooks: asStringArray(o.openingHooks ?? o.hooks),
    bodyStructure: asStringArray(o.bodyStructure ?? o.structure),
    ctaPatterns: asStringArray(o.ctaPatterns ?? o.cta),
    tagStrategy: asStringArray(o.tagStrategy ?? o.tags),
    coverTips: asStringArray(o.coverTips ?? o.cover),
    avoid: asStringArray(o.avoid ?? o.avoid_list),
  };
}

/** LLM 常把 prompt 里的示例占位符原样返回（标题1、钩子1…） */
const PLAYBOOK_STUB_RE =
  /^(标题\d*|钩子\d*|结构\d*|引流\d*|标签\d*|封面\d*|避免\d*)$/i;

function playbookItemIsStub(s: string): boolean {
  return PLAYBOOK_STUB_RE.test(s.trim());
}

function playbookIsPromptStub(playbook: ViralStructureReport["playbook"]): boolean {
  const all = [
    ...playbook.titlePatterns,
    ...playbook.openingHooks,
    ...playbook.bodyStructure,
    ...playbook.ctaPatterns,
    ...playbook.tagStrategy,
    ...playbook.coverTips,
    ...playbook.avoid,
  ];
  if (!all.length) return false;
  const stubs = all.filter(playbookItemIsStub).length;
  return stubs >= Math.max(2, Math.ceil(all.length * 0.5));
}

function emptyPlaybook(): ViralStructureReport["playbook"] {
  return {
    titlePatterns: [],
    openingHooks: [],
    bodyStructure: [],
    ctaPatterns: [],
    tagStrategy: [],
    coverTips: [],
    avoid: [],
  };
}

function parseAnalysisLlmPayload(data: unknown): {
  playbook: ViralStructureReport["playbook"];
  summary: string;
} {
  const o = unwrapLlmRecord(data, ["playbook", "analysis", "result"]);
  const playbook = normalizePlaybook(
    o.playbook ?? o.template ?? o.structure ?? o["爆款结构"]
  );
  const summary = String(
    o.summary ?? o.contentAngle ?? o.analysis ?? o["总结"] ?? ""
  ).trim();
  return { playbook, summary };
}

export interface ViralStructureReport {
  generatedAt: string;
  projectRoot: string;
  projectName: string;
  /** 用户是否勾选了 xiaohongshu-mcp */
  xhsMcpRequested?: boolean;
  /** 是否成功连上 MCP 并搜到样本 */
  xhsMcpEnabled?: boolean;
  mcpUrl?: string;
  xhsMcpSessionEnd?: { ok: boolean; message: string };
  /** 是否使用快速调研（少搜词、合并 AI） */
  fastMode?: boolean;
  keywords: PlatformKeyword[];
  samples: Array<{
    keyword: string;
    notes: XhsSearchNote[];
    searchWarning?: string;
  }>;
  playbook: {
    titlePatterns: string[];
    openingHooks: string[];
    bodyStructure: string[];
    ctaPatterns: string[];
    tagStrategy: string[];
    coverTips: string[];
    avoid: string[];
  };
  rawLlmNotes?: string;
  productUnderstanding?: ProductUnderstanding;
  expandedKeywords?: ExpandedKeyword[];
  /** 单条爆款归因（标题/内容/封面/视频等维度推断） */
  viralInsights?: ViralNoteInsight[];
  /** 结合本项目的最佳复刻方案 */
  replicationPlan?: ReplicationPlan;
  /** redbook CLI 话题校验（与 MCP 搜词并行） */
  topicValidation?: RedbookTopicValidationResult;
  /** 用户粘贴的对标链接 */
  manualSampleUrls?: string[];
  manualSampleCount?: number;
  /** 样本来源摘要（MCP / 粘贴 / 无样本） */
  sampleSourceSummary?: string;
  /** 调研质量提示（占位符、无样本等） */
  reportWarnings?: string[];
  /** mp-data-console 公众号库采样 */
  mpDataConsoleRequested?: boolean;
  mpDataConsoleEnabled?: boolean;
  mpDataConsoleApiUrl?: string;
  /** 互联网公开检索 */
  webSearchRequested?: boolean;
  webSearchEnabled?: boolean;
  webSearchProvider?: string;
  /** 本次启用的调研来源摘要 */
  researchSourcesUsed?: string;
  /** 配图/截图指引（Markdown） */
  screenshotGuideMarkdown?: string;
  screenshotShots?: ScreenshotShot[];
  /** lucasygu/redbook CLI 爆款拆解（若已安装） */
  redbookViral?: import("./adapters/redbook-viral.js").RedbookViralEnrichment;
  /** 调研模式：project=代码项目；expert=专家引流场景 */
  researchMode?: "project" | "expert";
  /** 专家引流场景主题 */
  scenarioTopic?: string;
  /** 场景2 · 工具知识库评估 */
  toolEvaluation?: ToolKnowledgeEvaluation;
  /** 专家一体化解决方案（流程/积木/指标/图表） */
  expertSolution?: ExpertSolutionPlan;
  /** 场景2 · 可售卖行业深度报告 */
  industryReport?: IndustryReport;
  industryReportMarkdown?: string;
  deepResearchPlan?: DeepResearchPlan;
  /** 配图 + 视频脚本媒体包 */
  mediaPack?: ContentMediaPack;
  mediaPackMarkdown?: string;
}

export async function runViralResearch(input: {
  projectRoot: string;
  matrixRoot: string;
  config: MatrixConfig;
  maxKeywords?: number;
  /** 为 true 时通过 xiaohongshu-mcp 搜小红书样本；false 仅 AI 分析 */
  useXhsMcp?: boolean;
  /** 快速模式：少搜词、跳过详情、合并 AI 轮次 */
  fastMode?: boolean;
  /** 粘贴的小红书/公众号/头条链接，与 MCP 搜词样本合并分析 */
  manualSampleUrls?: string[];
  /** 为 true 时从 mp-data-console 本地库按关键词搜公众号对标文 */
  useMpDataConsole?: boolean;
  /** 为 true 时按关键词检索互联网公开内容（Serper / Jina） */
  useWebSearch?: boolean;
  useToolKnowledgeBase?: boolean;
  /** 显式指定样本来源（优先于上面三个布尔开关） */
  researchSources?: {
    xiaohongshu?: boolean;
    wechatMp?: boolean;
    web?: boolean;
    toolKnowledgeBase?: boolean;
  };
  /** expert=按行业场景调研，不扫代码项目 */
  mode?: "project" | "expert";
  /** 专家模式主题，如「中小型模具企业生产管理」 */
  scenarioTopic?: string;
}): Promise<{
  reportPath: string;
  markdownPath: string;
  industryReportPath?: string;
  mediaPackPath?: string;
  report: ViralStructureReport;
}> {
  const runtime = resolveResearchRuntimeOptions(
    input.config,
    input.fastMode
  );

  const llm = resolveLlmConfig(input.config);
  if (!llm.enabled) {
    throw new Error("未配置大模型 API Key，请先在控制台保存 API 配置");
  }

  const isExpert =
    input.mode === "expert" &&
    !!input.scenarioTopic?.trim() &&
    input.config.expert?.enabled !== false;

  const sources = resolveResearchSources({
    config: input.config,
    isExpert,
    useXhsMcp: input.useXhsMcp,
    useMpDataConsole: input.useMpDataConsole,
    useWebSearch: input.useWebSearch,
    useToolKnowledgeBase: input.useToolKnowledgeBase,
    researchSources: input.researchSources,
  });
  const useXhsMcp = sources.xiaohongshu;
  const useMpDataConsole = sources.wechatMp;
  const useWebSearch =
    sources.web && getWebSearchConfig(input.config).enabled;
  const useToolKnowledgeBase = sources.toolKnowledgeBase;

  let projectRoot: string;
  let meta: import("./types.js").ProjectMeta;
  let sellingPoints: import("./types.js").SellingPoint[];
  let brief: Awaited<ReturnType<typeof deepScanProject>>;
  let keywordResult: {
    contentAngle: string;
    keywords: PlatformKeyword[];
    expandedKeywords: ExpandedKeyword[];
    productUnderstanding: ProductUnderstanding;
  };
  let scenarioTopic: string | undefined;

  if (isExpert) {
    scenarioTopic = input.scenarioTopic!.trim();
    const ctx = await buildExpertScenarioContext({
      matrixRoot: input.matrixRoot,
      config: input.config,
      scenarioTopic,
      llm,
      compact: runtime.fastMode,
    });
    projectRoot = ctx.meta.rootPath;
    meta = ctx.meta;
    sellingPoints = [buildExpertSellingPoint(scenarioTopic, ctx.productUnderstanding)];
    brief = buildExpertProjectBrief(scenarioTopic, projectRoot, ctx.productUnderstanding);
    keywordResult = {
      contentAngle: ctx.contentAngle || ctx.productUnderstanding.oneLinePitch,
      keywords: ctx.keywords.slice(0, 20),
      expandedKeywords: ctx.expandedKeywords,
      productUnderstanding: sanitizeProductUnderstanding(ctx.productUnderstanding),
    };
    if (keywordResult.keywords.length === 0 && keywordResult.expandedKeywords.length) {
      keywordResult.keywords = keywordResult.expandedKeywords.slice(0, 12).map((k) => ({
        term: k.term,
        platform: k.platform,
        reason: k.reason,
      }));
    }
  } else {
    projectRoot = path.resolve(input.projectRoot);
    const scanned = await scanProject(projectRoot);
    meta = scanned.meta;
    sellingPoints = scanned.sellingPoints;
    brief = await deepScanProject(projectRoot);
    const seedKeywords = extractSeedKeywords(meta, sellingPoints);

    const understanding = await analyzeProductUnderstanding({
      llm,
      brief,
      sellingPoints,
      compact: runtime.fastMode,
    });

    const expanded = await expandTrafficKeywords({
      llm,
      brief,
      understanding,
      sellingPoints,
      compact: runtime.fastMode,
    });

    const filteredExpanded = filterKeywordsByUnderstanding(
      expanded.keywords,
      understanding,
      brief
    );

    const seedExpanded: ExpandedKeyword[] = seedKeywords.map((k) => ({
      ...k,
      category: "documented" as const,
      trafficHint: "中",
    }));

    const mergedExpanded: ExpandedKeyword[] = [];
    const seenKw = new Set<string>();
    for (const k of [...seedExpanded, ...filteredExpanded]) {
      const key = k.term.toLowerCase();
      if (seenKw.has(key)) continue;
      seenKw.add(key);
      mergedExpanded.push(k);
      if (mergedExpanded.length >= (runtime.fastMode ? 12 : 20)) break;
    }

    const mergedExpandedClean = filterExpandedFolderNames(mergedExpanded, projectRoot);

    keywordResult = {
      contentAngle:
        expanded.contentAngle ||
        understanding.contentAngle ||
        understanding.oneLinePitch,
      keywords: filterOutProjectFolderNames(
        mergeKeywords(
          seedKeywords,
          expandedToPlatformKeywords(filteredExpanded),
          20
        ),
        projectRoot
      ),
      expandedKeywords: mergedExpandedClean,
      productUnderstanding: sanitizeProductUnderstanding(understanding),
    };

    if (keywordResult.keywords.length === 0) {
      keywordResult.keywords = filterOutProjectFolderNames(
        seedKeywords.length
          ? seedKeywords
          : [
              {
                term: "飞书多维表",
                platform: "xiaohongshu" as const,
                reason: "默认补充",
              },
            ],
        projectRoot
      );
    }
  }

  const maxKw = input.maxKeywords ?? 8;

  const categoryPriority: Record<string, number> = {
    aiTraffic: 0,
    searchIntent: 1,
    painPoint: 2,
    scenario: 3,
    documented: 4,
    longTail: 5,
  };

  const xhsTermsOrdered = keywordResult.expandedKeywords
    .filter((k) => k.platform === "xiaohongshu")
    .sort(
      (a, b) =>
        (categoryPriority[a.category] ?? 9) - (categoryPriority[b.category] ?? 9)
    );

  const seenTerms = new Set<string>();
  const allXhsSearchTerms: string[] = [];
  for (const k of xhsTermsOrdered) {
    const t = k.term.trim();
    const key = t.toLowerCase();
    if (!t || seenTerms.has(key)) continue;
    seenTerms.add(key);
    allXhsSearchTerms.push(t);
  }

  const researchMode = runtime;
  const mcpUrl = resolveXhsResearchMcpUrl(input.config);
  const maxTotal = researchMode.maxTotalKeywordSearches;
  const termsToSearch = allXhsSearchTerms.slice(0, maxTotal);
  const termsSkipped = allXhsSearchTerms.slice(maxTotal);

  const aiTrafficTerms = keywordResult.expandedKeywords
    .filter((k) => k.category === "aiTraffic" && k.platform === "xiaohongshu")
    .map((k) => k.term);
  const rbCfg = input.config.research?.redbookTopics;
  const topicsPromise = validateRedbookTopics({
    keywords: aiTrafficTerms,
    enabled: runtime.redbookTopicsEnabled,
    maxKeywords: runtime.redbookTopicMaxKeywords,
    timeoutPerKeywordMs: rbCfg?.timeoutPerKeywordMs,
    totalBudgetMs: rbCfg?.totalBudgetMs,
  });

  const mcpOnline = useXhsMcp ? await probeXhsMcp(mcpUrl) : false;
  const mcpSkipMsg = !useXhsMcp
    ? `本次未勾选调研小号，仅 AI 分析（无小红书样本）。`
    : !mcpOnline
      ? `已勾选调研 MCP，但未连接（${mcpUrl}）。请先启动小号 MCP 并扫码。`
      : undefined;

  const batchSize = researchMode.maxSearchesPerRun;
  const batchPauseSec = Math.round((researchMode.batchPauseMs ?? 45_000) / 1000);

  let sessionEnd: { ok: boolean; message: string } | undefined;
  const samples: ViralStructureReport["samples"] = [];
  const reportWarnings: string[] = [];

  if (!useXhsMcp) {
    for (const term of allXhsSearchTerms.slice(0, maxKw)) {
      samples.push({
        keyword: term,
        notes: [],
        searchWarning: mcpSkipMsg,
      });
    }
  } else if (!mcpOnline) {
    for (const term of termsToSearch.length ? termsToSearch : allXhsSearchTerms.slice(0, maxKw)) {
      samples.push({
        keyword: term,
        notes: [],
        searchWarning: mcpSkipMsg,
      });
    }
  } else if (termsToSearch.length === 0) {
    samples.push({
      keyword: keywordResult.contentAngle.slice(0, 20) || "飞书多维表",
      notes: [],
      searchWarning: "无可用搜索词，请检查关键词扩展",
    });
  } else {
    let consecutiveMcpFailures = 0;
    const mcpDegradeAfter = 2;
    const safe = await searchKeywordsInBatches({
      mcpUrl,
      keywords: termsToSearch,
      batchSize,
      delayWithinBatchMs: researchMode.delayBetweenSearchesMs,
      batchPauseMs: researchMode.batchPauseMs,
      logoutAfter: researchMode.logoutAfterResearch,
      searchFn: async (keyword) => {
        if (consecutiveMcpFailures >= mcpDegradeAfter) {
          return {
            notes: [],
            warning:
              "前几次 MCP 搜索已超时/失败，已跳过剩余关键词以节省时间。请检查 xiaohongshu-mcp 是否卡死、重启 MCP 或等待风控冷却后重试。",
          };
        }
        const r = await searchXiaohongshuNotes({
          mcpUrl,
          keyword,
          limit: runtime.maxNotesPerKeyword,
        });
        if (r.notes.length === 0 && r.warning) {
          consecutiveMcpFailures++;
        } else if (r.notes.length > 0) {
          consecutiveMcpFailures = 0;
        }
        return r;
      },
    });
    sessionEnd = safe.sessionEnd;
    const gotNotes = safe.samples.some((s) => s.notes.length > 0);
    for (const s of safe.samples) {
      const batchNote =
        termsToSearch.length > batchSize
          ? `（共 ${termsToSearch.length} 词 · 每批 ${batchSize} 个 · 批间约 ${batchPauseSec}s）`
          : "";
      samples.push({
        keyword: s.keyword,
        notes: s.notes as XhsSearchNote[],
        searchWarning: [s.searchWarning, batchNote].filter(Boolean).join(" ") || undefined,
      });
    }
    for (const term of termsSkipped) {
      samples.push({
        keyword: term,
        notes: [],
        searchWarning: `已达单次调研上限（maxTotalKeywordSearches=${maxTotal}），未搜索该词`,
      });
    }
    if (researchMode.logoutAfterResearch && sessionEnd) {
      const tail = sessionEnd.ok
        ? gotNotes
          ? "调研结束已清除 MCP 登录态，小号下次需重新扫码。"
          : "未拉到样本，已保留登录态便于重试；若仍失败请重新扫码。"
        : sessionEnd.message;
      if (samples[0]) {
        samples[0].searchWarning = [samples[0].searchWarning, tail]
          .filter(Boolean)
          .join(" ");
      }
    }
  }

  const manualUrls = (input.manualSampleUrls ?? [])
    .map((u) => u.trim())
    .filter(Boolean);

  const mpMode = getMpDataConsoleResearchMode(input.config);
  const mpApiUrl = resolveMpDataConsoleApiUrl(input.config);
  const mpOnline = useMpDataConsole ? await probeMpDataConsole(mpApiUrl) : false;

  if (useMpDataConsole && !mpMode.enabled) {
    samples.push({
      keyword: "公众号库",
      notes: [],
      searchWarning:
        "已勾选公众号库，但 config 中 mp-data-console 未启用。请在 project-matrix.config.json 开启 platforms.wechat.mpDataConsole.enabled。",
    });
  } else if (useMpDataConsole && mpOnline) {
    const mpSearchTerms = keywordResult.expandedKeywords
      .filter(
        (k) =>
          k.platform === "wechat" ||
          k.category === "aiTraffic" ||
          k.category === "painPoint" ||
          k.category === "longTail"
      )
      .map((k) => k.term);
    const fallbackTerms = keywordResult.keywords
      .filter((k) => k.platform === "wechat" || k.platform === "xiaohongshu")
      .map((k) => k.term);
    const mergedTerms = [...new Set([...mpSearchTerms, ...fallbackTerms])];

    const mpMaxKw = runtime.fastMode
      ? Math.min(mpMode.maxKeywordsPerRun, 3)
      : mpMode.maxKeywordsPerRun;

    const mpResult = await fetchMpDataResearchSamples({
      apiBaseUrl: mpApiUrl,
      keywords: mergedTerms,
      maxKeywords: mpMaxKw,
      articlesPerKeyword: runtime.fastMode
        ? Math.min(mpMode.maxArticlesPerKeyword, 3)
        : mpMode.maxArticlesPerKeyword,
      benchmarkMpNames: mpMode.benchmarkMpNames,
    });
    for (const s of mpResult.samples) {
      if (s.notes.length > 0 || s.searchWarning) {
        samples.push(s);
      }
    }
  } else if (useMpDataConsole && !mpOnline) {
    samples.push({
      keyword: "公众号库",
      notes: [],
      searchWarning: `已勾选 mp-data-console，但未连接（${mpApiUrl}）。请先运行 mp-data-console 并抓取对标公众号正文。`,
    });
  }

  let webSearchProvider: string | undefined;
  let deepResearchResult: DeepResearchResult | undefined;
  let industryReport: IndustryReport | undefined;

  const runDeep =
    isExpert &&
    getDeepResearchConfig(input.config).enabled &&
    (useWebSearch || useToolKnowledgeBase);

  if (runDeep) {
    try {
      deepResearchResult = await executeDeepResearch({
        llm,
        config: input.config,
        matrixRoot: input.matrixRoot,
        scenarioTopic: scenarioTopic!,
        understanding: keywordResult.productUnderstanding,
        compact: runtime.fastMode,
        useToolKnowledgeBase,
      });
      industryReport = deepResearchResult.industryReport;
      webSearchProvider = useWebSearch ? "deep-research" : "tool-kb";
      const seen = new Set<string>();
      const drNotes = deepResearchResult.notes.filter((n) => {
        const k = n.url ?? n.title;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
      samples.push({
        keyword: "深度研究·互联网",
        notes: drNotes.slice(0, 24),
        searchWarning: `多轮深度调研：${deepResearchResult.plan.subQuestions.length} 个子问题 · ${deepResearchResult.citations.length} 条引用`,
      });
      for (const f of deepResearchResult.findings) {
        if (f.items.length === 0) continue;
        samples.push({
          keyword: `深度研究·${f.question.slice(0, 24)}`,
          notes: webItemsToResearchNotes(f.items),
          searchWarning: f.synthesis.slice(0, 200),
        });
      }
      if (deepResearchResult.toolEvaluation) {
        samples.push({
          keyword: "工具知识库·性价比评估",
          notes: toolEvaluationToResearchNotes(deepResearchResult.toolEvaluation).slice(
            0,
            16
          ),
          searchWarning: deepResearchResult.toolEvaluation.evaluationSummary.slice(
            0,
            300
          ),
        });
      }
    } catch (e) {
      reportWarnings.push(
        `深度调研失败，已回退简单互联网检索：${e instanceof Error ? e.message : String(e)}`
      );
    }
  }

  if (useWebSearch && !deepResearchResult) {
    const webTerms = [
      ...keywordResult.expandedKeywords
        .filter(
          (k) =>
            k.category === "aiTraffic" ||
            k.category === "painPoint" ||
            k.category === "searchIntent" ||
            k.platform === "wechat"
        )
        .map((k) => k.term),
      scenarioTopic ?? meta.name,
      ...keywordResult.keywords.map((k) => k.term),
    ];
    const webResult = await fetchWebResearchSamples({
      config: input.config,
      keywords: webTerms,
      maxKeywords: runtime.fastMode ? 3 : undefined,
      fastMode: runtime.fastMode,
    });
    webSearchProvider = webResult.providerUsed;
    for (const s of webResult.samples) {
      if (s.notes.length > 0 || s.searchWarning) samples.push(s);
    }
    for (const w of webResult.warnings) {
      reportWarnings.push(w);
    }
  }

  if (manualUrls.length > 0) {
    const manual = await fetchManualResearchSamples({
      urls: manualUrls,
      mcpUrl,
      mcpOnline: useXhsMcp && mcpOnline,
      mpDataApiUrl: mpOnline ? mpApiUrl : undefined,
      mpDataOnline: mpOnline,
    });
    if (manual.notes.length > 0) {
      samples.unshift({
        keyword: "手动粘贴链接",
        notes: manual.notes,
        searchWarning: manual.warnings.length
          ? manual.warnings.join("；")
          : "来自用户粘贴的对标链接（小红书优先 MCP 详情，公众号/头条为页面抓取）",
      });
    } else if (manual.warnings.length) {
      samples.unshift({
        keyword: "手动粘贴链接",
        notes: [],
        searchWarning: manual.warnings.join("；"),
      });
    }
  }

  if (useXhsMcp && mcpOnline && runtime.maxNoteDetailFetches > 0) {
    const maxEnrich = Math.min(runtime.maxNoteDetailFetches, 8);
    let done = 0;
    for (const s of samples) {
      for (let i = 0; i < s.notes.length && done < maxEnrich; i++) {
        const n = s.notes[i];
        if (!n.noteId) continue;
        s.notes[i] = await enrichXhsNoteDetail({ mcpUrl, note: n });
        done++;
        if (done < maxEnrich) {
          await new Promise((r) => setTimeout(r, 1500));
        }
      }
    }
  }

  const combined = await analyzeResearchCombined({
    llm,
    samples,
    productUnderstanding: keywordResult.productUnderstanding,
    contentAngle: keywordResult.contentAngle,
    projectName: meta.name,
    sellingPoints: sellingPoints.map((s) => s.title),
    compact: runtime.fastMode,
  });

  const topicValidation = await topicsPromise;

  let analysis = {
    playbook: combined.playbook,
    summary: combined.summary,
  };
  const attribution = {
    insights: combined.insights,
    replicationPlan: combined.replicationPlan,
  };

  if (playbookIsPromptStub(analysis.playbook)) {
    analysis.playbook = emptyPlaybook();
  }
  if (playbookIsPromptStub(combined.playbook)) {
    reportWarnings.push(
      "AI 返回了提示词占位符（如「标题1」「钩子1」），已按项目信息自动补全；建议小号登录成功或有样本后重新点「AI 爆款调研」。"
    );
  }

  if (!analysis.summary.trim()) {
    analysis.summary =
      keywordResult.contentAngle ||
      keywordResult.productUnderstanding.oneLinePitch ||
      `${meta.name} 的内容定位：围绕真实交付场景做案例拆解。`;
  }
  const pu = keywordResult.productUnderstanding;
  if (!analysis.playbook.titlePatterns.length) {
    const pitch = pu.oneLinePitch?.slice(0, 18) || scenarioTopic?.slice(0, 12) || "实战案例";
    if (isExpert) {
      analysis.playbook.titlePatterns = [
        `${pu.targetUsers[0] ?? "老板"}｜${pu.corePainPoints[0] ?? "人力黑洞"}怎么算清？`,
        `拆解 N 人团队：为什么加班却不赚钱？`,
        `${pitch}｜工具插座降维方案`,
      ];
    } else {
      analysis.playbook.titlePatterns = [
        `${pitch}｜${pu.coreCapabilities[0] ?? "核心能力"}`,
        `飞书多维表｜${pu.corePainPoints[0] ?? "业务痛点"}解决方案`,
      ];
    }
  }
  if (!analysis.playbook.openingHooks.length) {
    analysis.playbook.openingHooks = isExpert
      ? [
          "你的团队是不是也在「加班很多、利润很薄」？",
          `很多 ${pu.targetUsers[0] ?? "老板"} 不是不努力，是时间与薪酬黑洞没算清…`,
        ]
      : [
          "你是不是也在用 Excel/群聊硬扛对账？",
          `很多 ${pu.targetUsers[0] ?? "团队"} 都卡在这一点…`,
        ];
  }
  if (!analysis.playbook.bodyStructure.length) {
    analysis.playbook.bodyStructure = [
      "痛点 1 句",
      "项目背景（打码）",
      "3 步做法/界面要点",
      "Before/After 或结果",
    ];
  }
  if (!analysis.playbook.ctaPatterns.length) {
    analysis.playbook.ctaPatterns = isExpert
      ? [
          "评论「清单」领工具链组合 + 沙盘架构",
          "私信「智序」预约定制落地搭建",
        ]
      : [
          "评论「对账/插件」领字段清单",
          "私信获取 demo 说明",
        ];
  }
  if (!analysis.playbook.tagStrategy.length) {
    analysis.playbook.tagStrategy = isExpert
      ? [
          `#效能重构 #工具插座 #${pu.domainTags[0] ?? "数字化"}`,
          "#数据孤岛 #老板看板 #ROI · 每篇 5～8 个可搜标签",
        ]
      : [
          `核心：#飞书多维表 #${pu.domainTags[0] ?? "数字化"}`,
          "痛点：#财务对账 #销售对账 #对账工具",
          "场景：#中小企业数字化 #SaaS工具 · 每篇 5～8 个标签，首条标题含主关键词",
        ];
  }
  if (!analysis.playbook.coverTips.length) {
    analysis.playbook.coverTips = isExpert
      ? [
          "封面 6～12 字：痛点或算账结果（如「10 人团队每月浪费多少？」）",
          "轮播 2：隐性薪酬对比表；轮播 3：Mermaid 沙盘截图",
          "信息图大字报 + 对比色，避免代码截图",
        ]
      : [
          "主标题 6～12 字：痛点或结果（如「对账从 3 天到 2 小时」）",
          "副标题小字：飞书多维表 / 插件截图打码",
          "左侧产品界面缩略图 + 右侧大字，深色底浅字或对比色块",
        ];
  }
  if (!analysis.playbook.avoid.length) {
    analysis.playbook.avoid = [
      "夸大承诺、绝对化用语（最好/第一/保证赚钱）",
      "未打码的客户数据、合同金额、内部系统全称",
      "纯功能罗列无场景；标题党与项目无关的热词蹭流",
    ];
  }

  const redbookTags = topicValidation.items
    .flatMap((item) =>
      item.ok ? item.topics.map((t) => `#${t.name.replace(/^#/, "")}`) : []
    )
    .slice(0, 8);
  if (redbookTags.length > 0) {
    analysis.playbook.tagStrategy = [
      `redbook 话题校验（Top ${topicValidation.items.length} 个 aiTraffic 词）：${redbookTags.join(" ")}`,
      ...analysis.playbook.tagStrategy,
    ].slice(0, 6);
  }

  const totalSampleNotes = samples.reduce((n, s) => n + s.notes.length, 0);

  if (
    !attribution.replicationPlan.titleFormulas.length &&
    analysis.playbook.titlePatterns.length > 0
  ) {
    attribution.replicationPlan = {
      ...attribution.replicationPlan,
      titleFormulas: analysis.playbook.titlePatterns.slice(0, 5),
      structureSteps: analysis.playbook.bodyStructure.length
        ? analysis.playbook.bodyStructure
        : ["痛点", "案例背景", "做法步骤", "结果/清单"],
      coverOrThumbnail: analysis.playbook.coverTips.length
        ? analysis.playbook.coverTips
        : ["封面大字痛点或结果", "产品界面缩略图打码"],
      mustHaveElements: [
        ...analysis.playbook.openingHooks.slice(0, 2),
        ...analysis.playbook.ctaPatterns.slice(0, 2),
      ].filter(Boolean),
      rationale:
        attribution.replicationPlan.rationale?.trim() ||
        (totalSampleNotes > 0
          ? "基于样本笔记结构与产品理解归纳。"
          : "无小红书样本，由产品理解与 playbook 推断，建议补样本后重跑。"),
      projectFit:
        attribution.replicationPlan.projectFit?.trim() ||
        pu.oneLinePitch ||
        keywordResult.contentAngle,
    };
  }

  const hasXhsSamples = samples.some(
    (s) =>
      s.notes.length > 0 &&
      s.keyword !== "手动粘贴链接" &&
      !s.keyword.startsWith("公众号库")
  );
  const hasWechatDbSamples = samples.some(
    (s) => s.keyword.startsWith("公众号库") && s.notes.length > 0
  );
  const hasManualSamples = samples.some(
    (s) => s.keyword === "手动粘贴链接" && s.notes.length > 0
  );
  const hasWebSamples = samples.some(
    (s) =>
      (s.keyword.startsWith("互联网·") || s.keyword.startsWith("深度研究·")) &&
      s.notes.length > 0
  );
  const parts: string[] = [];
  if (hasXhsSamples) parts.push("小红书 MCP");
  if (hasWechatDbSamples) parts.push("mp-data-console 公众号库");
  if (hasWebSamples) parts.push(`互联网/深度研究${webSearchProvider ? `(${webSearchProvider})` : ""}`);
  if (hasManualSamples) parts.push("粘贴链接");

  const sourcesUsedLabels: string[] = [];
  if (useXhsMcp) sourcesUsedLabels.push("小红书");
  if (useMpDataConsole) sourcesUsedLabels.push("公众号库");
  if (useToolKnowledgeBase) sourcesUsedLabels.push("工具知识库");
  const researchSourcesUsed =
    sourcesUsedLabels.length > 0 ? sourcesUsedLabels.join(" + ") : "仅 AI 推断（未勾选任何样本来源）";
  let sampleSourceSummary: string;
  const mcpAllTimeout = samples.some(
    (s) =>
      s.searchWarning?.includes("请求超时") ||
      s.searchWarning?.includes("超时/失败")
  );
  if (totalSampleNotes === 0) {
    sampleSourceSummary = `无外部样本（${researchSourcesUsed}）：playbook 为 AI 推断。请勾选小红书 / 公众号库 / 互联网检索，或粘贴对标链接后重跑。`;
    reportWarnings.push(
      "未采集到任何外部样本。可勾选「互联网内容搜集」补充公开资料，或粘贴 2～3 条对标链接。"
    );
    if (mcpAllTimeout) {
      reportWarnings.push(
        "小红书 MCP 搜索连续超时：请重启 E:\\tools\\xiaohongshu-mcp，确认已登录，等待 20～40 分钟后再搜；或先多粘贴 3～5 条高藏对标链接。"
      );
    }
  } else {
    sampleSourceSummary = `${parts.join(" + ") || "混合来源"}，共 ${totalSampleNotes} 条样本。`;
  }

  const primarySp = sellingPoints[0];
  const puSanitized = keywordResult.productUnderstanding;
  let screenshotGuideMarkdown: string | undefined;
  let screenshotShots: ScreenshotShot[] | undefined;

  const previewForRedbook: ViralStructureReport = {
    generatedAt: new Date().toISOString(),
    projectRoot,
    projectName: meta.name,
    keywords: keywordResult.keywords,
    samples,
    playbook: analysis.playbook,
  };
  const topForRedbook = pickTopResearchNotes(previewForRedbook, 5);
  const redbookUrls = [
    ...new Set([
      ...manualUrls,
      ...topForRedbook.map((n) => n.url).filter((u): u is string => !!u),
    ]),
  ].slice(0, 3);
  const redbookViral =
    redbookUrls.length > 0
      ? await enrichNotesWithRedbookViral({
          urls: redbookUrls,
          maxUrls: 3,
          tryViralTemplate: redbookUrls.length <= 3,
        })
      : undefined;
  if (redbookViral && !redbookViral.available && redbookViral.skippedReason) {
    reportWarnings.push(redbookViral.skippedReason);
  }

  let expertSolution: ExpertSolutionPlan | undefined;
  let mediaPack: ContentMediaPack | undefined;
  if (isExpert && scenarioTopic) {
    const personaPrefix = await buildExpertLlmSystemPrefix({
      matrixRoot: input.matrixRoot,
      config: input.config,
      includeVocabulary: true,
    });
    expertSolution = await synthesizeExpertSolution({
      llm,
      scenarioTopic,
      understanding: keywordResult.productUnderstanding,
      report: {
        playbook: analysis.playbook,
        samples,
        viralInsights: attribution.insights,
        replicationPlan: attribution.replicationPlan,
        rawLlmNotes: analysis.summary,
      },
      brand: resolveExpertBrand(input.config),
      personaPrefix,
      industryReport,
      compact: runtime.fastMode,
    });

    const imgTemplate = buildExpertImageGuideTemplate({
      scenarioTopic: scenarioTopic!,
      expertSolution,
    });
    let imgMd = imgTemplate.markdown;
    if (llm.enabled) {
      imgMd = await enhanceExpertImageGuideWithLlm({
        matrixRoot: input.matrixRoot,
        config: input.config,
        scenarioTopic: scenarioTopic!,
        report: {
          playbook: analysis.playbook,
          expertSolution,
          productUnderstanding: puSanitized,
        },
        templateMarkdown: imgTemplate.markdown,
      });
    }
    screenshotGuideMarkdown = imgMd;
    screenshotShots = imgTemplate.shots;

    mediaPack = await generateContentMediaPack({
      matrixRoot: input.matrixRoot,
      config: input.config,
      scenarioTopic: scenarioTopic!,
      industryReport,
      expertSolution,
      imageSuggestions: imgTemplate.suggestions,
      imageMarkdown: imgMd,
    });
  } else if (primarySp) {
    const template = buildScreenshotGuideTemplate({
      projectName: meta.name,
      sellingPoint: primarySp,
      brief,
      screenshotUrls: input.config.assets?.screenshotUrls,
      replicationPlan: attribution.replicationPlan,
      oneLinePitch: puSanitized.oneLinePitch,
    });
    let md = template.markdown;
    if (
      llm.enabled &&
      (sellingPointHasTechnicalEvidence(primarySp) ||
        totalSampleNotes === 0)
    ) {
      md = await enhanceScreenshotGuideWithLlm({
        config: input.config,
        projectName: meta.name,
        sellingPoint: primarySp,
        brief,
        templateMarkdown: template.markdown,
      });
    }
    screenshotGuideMarkdown = md;
    screenshotShots = template.shots;
  }

  const report: ViralStructureReport = {
    generatedAt: new Date().toISOString(),
    projectRoot,
    projectName: meta.name,
    researchMode: isExpert ? "expert" : "project",
    scenarioTopic,
    expertSolution,
    industryReport,
    toolEvaluation: deepResearchResult?.toolEvaluation,
    industryReportMarkdown: industryReport
      ? formatIndustryReportMarkdown(industryReport)
      : deepResearchResult?.industryReportMarkdown,
    deepResearchPlan: deepResearchResult?.plan,
    mediaPack,
    mediaPackMarkdown: mediaPack
      ? formatContentMediaPackMarkdown(mediaPack)
      : undefined,
    xhsMcpRequested: useXhsMcp,
    xhsMcpEnabled: useXhsMcp && mcpOnline,
    mcpUrl: useXhsMcp ? mcpUrl : undefined,
    xhsMcpSessionEnd: sessionEnd,
    fastMode: runtime.fastMode,
    mpDataConsoleRequested: useMpDataConsole,
    mpDataConsoleEnabled: useMpDataConsole && mpOnline,
    mpDataConsoleApiUrl: useMpDataConsole ? mpApiUrl : undefined,
    webSearchRequested: useWebSearch,
    webSearchEnabled: useWebSearch && hasWebSamples,
    webSearchProvider: webSearchProvider,
    researchSourcesUsed,
    keywords: keywordResult.keywords,
    expandedKeywords: keywordResult.expandedKeywords,
    productUnderstanding: keywordResult.productUnderstanding,
    samples,
    playbook: analysis.playbook,
    rawLlmNotes: analysis.summary,
    viralInsights: attribution.insights,
    replicationPlan: attribution.replicationPlan,
    topicValidation,
    manualSampleUrls: manualUrls.length ? manualUrls : undefined,
    manualSampleCount: hasManualSamples
      ? samples.find((s) => s.keyword === "手动粘贴链接")?.notes.length ?? 0
      : 0,
    sampleSourceSummary,
    reportWarnings: reportWarnings.length ? reportWarnings : undefined,
    screenshotGuideMarkdown,
    screenshotShots,
    redbookViral,
  };

  const dir = path.join(projectRoot, ".project-matrix", "research");
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const jsonPath = path.join(dir, `viral-${stamp}.json`);
  const mdPath = path.join(dir, `viral-${stamp}.md`);
  const industryMdPath = industryReport
    ? path.join(dir, `industry-report-${stamp}.md`)
    : undefined;
  const mediaMdPath = mediaPack
    ? path.join(dir, `media-pack-${stamp}.md`)
    : undefined;

  await writeFile(jsonPath, JSON.stringify(report, null, 2), "utf-8");
  await writeFile(mdPath, formatResearchMarkdown(report, analysis.summary), "utf-8");
  if (industryMdPath && report.industryReportMarkdown) {
    await writeFile(industryMdPath, report.industryReportMarkdown, "utf-8");
  }
  if (mediaMdPath && report.mediaPackMarkdown) {
    await writeFile(mediaMdPath, report.mediaPackMarkdown, "utf-8");
  }

  return {
    reportPath: jsonPath,
    markdownPath: mdPath,
    industryReportPath: industryMdPath,
    mediaPackPath: mediaMdPath,
    report,
  };
}

function formatResearchMarkdown(r: ViralStructureReport, summary: string): string {
  const isExpert = r.researchMode === "expert";
  const lines: string[] = [
    isExpert
      ? `# 专家引流调研 · ${r.scenarioTopic ?? r.projectName}`
      : `# 爆款结构调研 · ${r.projectName}`,
    ``,
    isExpert
      ? `**模式**: 专家引流（行业场景 + 平台热帖 + 一体化方案）`
      : `**项目路径**: \`${r.projectRoot}\``,
    isExpert
      ? `**工作区**: \`${r.projectRoot}\``
      : `**数据来源**: 深度扫描该目录（README、docs、package.json、路由线索）`,
    ``,
    `生成时间: ${r.generatedAt}`,
    r.fastMode ? `**调研节奏**: 快速调研（少搜词 · 合并 AI 分析）` : "",
    ``,
    `**小红书 MCP**: ${
      r.xhsMcpRequested
        ? r.xhsMcpEnabled
          ? `调研小号已连接（${r.mcpUrl ?? ""}）· 仅搜样本`
          : `已勾选但未连接（${r.mcpUrl ?? "http://127.0.0.1:18060"}）`
        : "未勾选（仅 AI 分析）"
    }`,
    r.xhsMcpSessionEnd
      ? `**会话结束**: ${r.xhsMcpSessionEnd.ok ? "已清除登录 cookies" : r.xhsMcpSessionEnd.message}`
      : "",
    r.sampleSourceSummary ? `**样本来源**: ${r.sampleSourceSummary}` : "",
    r.mpDataConsoleRequested
      ? `**mp-data-console**: ${
          r.mpDataConsoleEnabled
            ? `已连接（${r.mpDataConsoleApiUrl ?? ""}）· 本地公众号库`
            : `已勾选但未连接（${r.mpDataConsoleApiUrl ?? "http://127.0.0.1:18011"}）`
        }`
      : "",
    r.webSearchRequested
      ? `**互联网检索**: ${
          r.webSearchEnabled
            ? `已采集（${r.webSearchProvider ?? "jina/serper"}）`
            : "已勾选但未拉到结果（可配置 Serper API Key 或检查网络）"
        }`
      : " **互联网检索**: 未勾选",
    r.researchSourcesUsed ? `**本次来源选项**: ${r.researchSourcesUsed}` : "",
    r.manualSampleUrls?.length
      ? `**粘贴链接**: ${r.manualSampleUrls.length} 条`
      : "",
    r.reportWarnings?.length
      ? `> ⚠️ ${r.reportWarnings.join(" ")}`
      : "",
    ``,
  ];

  const pu = r.productUnderstanding;
  if (pu) {
    lines.push(
      isExpert ? `## 行业场景理解（AI 归纳）` : `## 产品理解（AI 归纳）`,
      ``,
      `**一句话**: ${pu.oneLinePitch || "—"}`,
      ``,
      `**目标用户**: ${pu.targetUsers.join("、") || "—"}`,
      ``,
      `**核心痛点**:`,
      ...(pu.corePainPoints.length
        ? pu.corePainPoints.map((p) => `- ${p}`)
        : ["- —"]),
      ``,
      `**使用场景**:`,
      ...(pu.useScenarios.length
        ? pu.useScenarios.map((s) => `- ${s}`)
        : ["- —"]),
      ``,
      `**能力域**: ${pu.domainTags.join("、") || "—"}`,
      ``
    );
  }

  lines.push(`## 内容定位`, summary, ``);

  if (r.industryReportMarkdown?.trim()) {
    lines.push(
      `## 行业深度报告（可售卖 · 场景2）`,
      ``,
      `> 完整版见 \`industry-report-*.md\`，以下为摘要嵌入。`,
      ``,
      r.industryReport?.executiveSummary ?? r.industryReportMarkdown.slice(0, 2000),
      ``
    );
    if (r.industryReport?.commercial) {
      lines.push(
        `**理想买家**：${r.industryReport.commercial.idealBuyer}`,
        `**产品定位**：${r.industryReport.commercial.suggestedProductName}`,
        ``
      );
    }
  }

  if (r.expertSolution) {
    lines.push(formatExpertSolutionMarkdown(r.expertSolution), ``);
  }

  if (r.mediaPackMarkdown?.trim()) {
    lines.push(`---`, ``, r.mediaPackMarkdown.trim(), ``);
  } else if (r.screenshotGuideMarkdown?.trim()) {
    lines.push(r.screenshotGuideMarkdown.trim(), ``);
  }

  const categoryLabels: Record<string, string> = {
    documented: "文档已有词",
    aiTraffic: "AI 高流量词（垂直搜索表达）",
    searchIntent: "用户搜索词（文档可能未写）",
    painPoint: "痛点型",
    scenario: "场景型",
    longTail: "公众号长尾",
  };

  if (r.expandedKeywords?.length) {
    lines.push(`## 推荐搜索关键词（分类型）`, ``);
    const byCat = new Map<string, ExpandedKeyword[]>();
    for (const k of r.expandedKeywords) {
      const list = byCat.get(k.category) ?? [];
      list.push(k);
      byCat.set(k.category, list);
    }
    for (const [cat, list] of byCat) {
      lines.push(`### ${categoryLabels[cat] ?? cat}`, ``);
      for (const k of list) {
        const traffic = k.trafficHint ? ` · 流量${k.trafficHint}` : "";
        lines.push(
          `- **${k.term}**（${k.platform}${traffic}）— ${k.reason || "—"}`
        );
      }
      lines.push(``);
    }
  } else {
    lines.push(
      `## 推荐搜索关键词`,
      ...normalizeKeywords(r.keywords).map(
        (k) => `- **${k.term}**（${k.platform}）— ${k.reason}`
      ),
      ``
    );
  }

  const tv = r.topicValidation;
  if (tv?.items?.length) {
    lines.push(`## 话题校验（redbook · 与 MCP 搜词并行）`, ``);
    if (tv.skippedReason) {
      lines.push(`> ${tv.skippedReason}`, ``);
    }
    for (const item of tv.items) {
      lines.push(`### ${item.keyword}`, ``);
      if (!item.ok || item.topics.length === 0) {
        lines.push(`> ${item.error || "无话题结果"}`, ``);
        continue;
      }
      for (const t of item.topics.slice(0, 6)) {
        const metric = t.metric ? `（${t.metric}）` : "";
        lines.push(`- **#${t.name.replace(/^#/, "")}**${metric}`);
      }
      lines.push(``);
    }
  } else if (tv?.skippedReason) {
    lines.push(`## 话题校验（redbook）`, ``, `> ${tv.skippedReason}`, ``);
  }

  if (r.redbookViral?.available && r.redbookViral.items?.length) {
    lines.push(`## redbook 爆款拆解（CLI）`, ``);
    for (const item of r.redbookViral.items) {
      lines.push(`### ${item.command} · ${item.url.slice(0, 48)}`, ``);
      lines.push(item.output.slice(0, 2500), ``);
    }
  } else if (r.redbookViral?.skippedReason) {
    lines.push(
      `## redbook 爆款拆解`,
      ``,
      `> ${r.redbookViral.skippedReason}`,
      ``
    );
  }

  lines.push(`## 样本笔记（按关键词）`);

  for (const s of r.samples) {
    lines.push(`### ${s.keyword}`, ``);
    if (s.searchWarning) {
      lines.push(`> ${s.searchWarning}`, ``);
    }
    if (s.notes.length === 0) {
      lines.push(`_无样本，请在小红书手动搜索该词补看 5 篇高藏笔记_`, ``);
      continue;
    }
    for (const n of s.notes.slice(0, 8)) {
      const typeLabel = formatXhsNoteTypeLabel(n.noteType ?? "unknown");
      const link = n.url ? `[打开笔记](${n.url})` : "_无链接（缺少 noteId）_";
      const author = n.author ? ` · @${n.author}` : "";
      lines.push(
        `- **${n.title}** · ${typeLabel}${author} | 赞 ${n.likes} 藏 ${n.collects} 评 ${n.comments}`,
        `  - 链接：${link}`,
        `  ${n.desc.slice(0, 120)}${n.desc.length > 120 ? "…" : ""}`,
        ``
      );
    }
  }

  if (r.viralInsights?.length) {
    lines.push(`## 爆款归因（AI · 基于标题/摘要/互动）`, ``);
    lines.push(
      `> 说明：当前未接入封面/视频画面识别，「封面/画面」列为文字推断；要精准拆封面可接视觉模型或 [redbook analyze-viral](https://github.com/lucasygu/redbook)。`,
      ``
    );
    for (const ins of r.viralInsights.slice(0, 8)) {
      const score =
        ins.viralScore != null ? ` · 爆款分 ${ins.viralScore}` : "";
      const link = ins.url ? `[链接](${ins.url})` : "";
      lines.push(
        `### ${ins.title}${score}`,
        ``,
        `- **类型**：${ins.noteType} · **主因**：${ins.primaryDriver} ${link}`,
        `- **爆点**：${ins.drivers.join("；") || "—"}`,
        `- **标题钩子**：${ins.titleHook || "—"}`,
        `- **内容强项**：${ins.contentStrengths.join("；") || "—"}`,
        `- **画面/封面（推断）**：${ins.visualNotes.join("；") || "—"}`,
        `- **可借鉴**：${ins.replicationTip || "—"}`,
        ``
      );
    }
  }

  if (!r.mediaPackMarkdown?.trim() && r.screenshotGuideMarkdown?.trim()) {
    lines.push(r.screenshotGuideMarkdown.trim(), ``);
  }

  const rp = r.replicationPlan;
  if (rp) {
    const fmt =
      rp.recommendedFormat === "video"
        ? "视频"
        : rp.recommendedFormat === "image"
          ? "图文"
          : "图文或视频均可";
    lines.push(
      `## 本项目最佳复刻方案`,
      ``,
      `**建议形态**：${fmt}`,
      ``,
      rp.rationale,
      ``,
      `### 标题公式`,
      ...(rp.titleFormulas.length
        ? rp.titleFormulas.map((t) => `- ${t}`)
        : ["- —"]),
      ``,
      `### 正文结构`,
      ...(rp.structureSteps.length
        ? rp.structureSteps.map((t) => `- ${t}`)
        : ["- —"]),
      ``,
      `### 封面 / 视频首帧`,
      ...(rp.coverOrThumbnail.length
        ? rp.coverOrThumbnail.map((t) => `- ${t}`)
        : ["- —"]),
      ``,
      `### 必备元素`,
      ...(rp.mustHaveElements.length
        ? rp.mustHaveElements.map((t) => `- ${t}`)
        : ["- —"]),
      ``,
      `### 结合本项目`,
      rp.projectFit || "—",
      ``
    );
  }

  const p = normalizePlaybook(r.playbook);
  const bullets = (items: string[], fallback = "—") =>
    (items.length ? items : [fallback]).map((x) => `- ${x}`);

  lines.push(
    `## 可复用爆款结构（AI 归纳）`,
    ``,
    `### 标题套路`,
    ...bullets(p.titlePatterns, "（AI 未返回，请重试或换模型）"),
    ``,
    `### 开头钩子`,
    ...bullets(p.openingHooks),
    ``,
    `### 正文结构`,
    ...bullets(p.bodyStructure),
    ``,
    `### 结尾/引流`,
    ...bullets(p.ctaPatterns),
    ``,
    `### 标签策略`,
    ...bullets(p.tagStrategy),
    ``,
    `### 封面建议`,
    ...bullets(p.coverTips),
    ``,
    `### 避免`,
    ...bullets(p.avoid),
    ``,
    `---`,
    `下一步：在 project-matrix 中「批量规划」→「生成草稿」，把以上结构套进你的真实案例。`
  );

  return lines.join("\n");
}
