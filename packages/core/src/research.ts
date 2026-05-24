import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { MatrixConfig } from "./config.js";
import { resolveXhsResearchMcpUrl, getXhsResearchMode } from "./config.js";
import { resolveLlmConfig, chatJson } from "./llm.js";
import { scanProject } from "./scan.js";
import {
  probeXhsMcp,
  searchXiaohongshuNotes,
  type XhsSearchNote,
} from "./adapters/xhs-search.js";
import { searchKeywordsWithSafety } from "./adapters/xhs-session.js";

import { deepScanProject } from "./deep-scan.js";
import {
  analyzeProductUnderstanding,
  expandTrafficKeywords,
  filterKeywordsByUnderstanding,
  expandedToPlatformKeywords,
  type ExpandedKeyword,
  type ProductUnderstanding,
} from "./keyword-strategy.js";
import {
  extractSeedKeywords,
  mergeKeywords,
  type PlatformKeyword,
} from "./research-keywords.js";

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

function parseAnalysisLlmPayload(data: unknown): {
  playbook: ViralStructureReport["playbook"];
  summary: string;
} {
  const o =
    data && typeof data === "object" ? (data as Record<string, unknown>) : {};
  const playbook = normalizePlaybook(o.playbook ?? o.template ?? o.structure);
  const summary = String(o.summary ?? o.contentAngle ?? o.analysis ?? "");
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
}

export async function runViralResearch(input: {
  projectRoot: string;
  matrixRoot: string;
  config: MatrixConfig;
  maxKeywords?: number;
  /** 为 true 时通过 xiaohongshu-mcp 搜小红书样本；false 仅 AI 分析 */
  useXhsMcp?: boolean;
}): Promise<{ reportPath: string; markdownPath: string; report: ViralStructureReport }> {
  const projectRoot = path.resolve(input.projectRoot);
  const llm = resolveLlmConfig(input.config);
  const { meta, sellingPoints } = await scanProject(projectRoot);
  const brief = await deepScanProject(projectRoot);
  const maxKw = input.maxKeywords ?? 8;
  const seedKeywords = extractSeedKeywords(meta, sellingPoints);

  const understanding = await analyzeProductUnderstanding({
    llm,
    brief,
    sellingPoints,
  });

  const expanded = await expandTrafficKeywords({
    llm,
    brief,
    understanding,
    sellingPoints,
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
  const seen = new Set<string>();
  for (const k of [...seedExpanded, ...filteredExpanded]) {
    const key = k.term.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    mergedExpanded.push(k);
    if (mergedExpanded.length >= 15) break;
  }

  const keywordResult = {
    contentAngle:
      expanded.contentAngle ||
      understanding.contentAngle ||
      understanding.oneLinePitch,
    keywords: mergeKeywords(
      seedKeywords,
      expandedToPlatformKeywords(filteredExpanded),
      15
    ),
    expandedKeywords: mergedExpanded,
    productUnderstanding: understanding,
  };

  if (keywordResult.keywords.length === 0) {
    keywordResult.keywords = seedKeywords.length
      ? seedKeywords
      : [{ term: meta.name, platform: "xiaohongshu" as const, reason: "项目名" }];
  }

  const xhsKeywords = keywordResult.keywords.filter(
    (k) => k.platform === "xiaohongshu"
  );
  const searchKeywords = (
    xhsKeywords.length > 0 ? xhsKeywords : keywordResult.keywords
  ).slice(0, maxKw);

  const useXhsMcp = input.useXhsMcp === true;
  const researchMode = getXhsResearchMode(input.config);
  const mcpUrl = resolveXhsResearchMcpUrl(input.config);
  const mcpOnline = useXhsMcp ? await probeXhsMcp(mcpUrl) : false;
  const mcpSkipMsg = !useXhsMcp
    ? "本次未勾选 xiaohongshu-mcp，仅 AI 分析（无小红书样本）。"
    : !mcpOnline
      ? `已勾选调研 MCP，但未连接（${mcpUrl}）。请先启动小号 MCP 并扫码。`
      : undefined;

  const maxSearches = Math.min(
    researchMode.maxSearchesPerRun,
    maxKw,
    searchKeywords.length
  );
  const keywordsToSearch = searchKeywords
    .slice(0, maxSearches)
    .map((k) => k.term);

  let sessionEnd: { ok: boolean; message: string } | undefined;
  const samples: ViralStructureReport["samples"] = [];

  if (!useXhsMcp) {
    for (const kw of searchKeywords) {
      samples.push({
        keyword: kw.term,
        notes: [],
        searchWarning: mcpSkipMsg,
      });
    }
  } else if (!mcpOnline) {
    for (const kw of searchKeywords) {
      samples.push({
        keyword: kw.term,
        notes: [],
        searchWarning: mcpSkipMsg,
      });
    }
  } else {
    const safe = await searchKeywordsWithSafety({
      mcpUrl,
      keywords: keywordsToSearch,
      delayMs: researchMode.delayBetweenSearchesMs,
      maxKeywords: maxSearches,
      logoutAfter: researchMode.logoutAfterResearch,
      searchFn: async (keyword) => {
        const r = await searchXiaohongshuNotes({
          mcpUrl,
          keyword,
          limit: input.config.research?.maxNotesPerKeyword ?? 8,
        });
        return r;
      },
    });
    sessionEnd = safe.sessionEnd;
    for (const s of safe.samples) {
      samples.push({
        keyword: s.keyword,
        notes: s.notes as XhsSearchNote[],
        searchWarning: s.searchWarning,
      });
    }
    if (searchKeywords.length > maxSearches) {
      for (const kw of searchKeywords.slice(maxSearches)) {
        samples.push({
          keyword: kw.term,
          notes: [],
          searchWarning: `本次限频：仅搜前 ${maxSearches} 个关键词（可在 config 调整 maxSearchesPerRun）`,
        });
      }
    }
    if (researchMode.logoutAfterResearch && sessionEnd) {
      const tail = sessionEnd.ok
        ? "调研结束已清除 MCP 登录态，小号下次需重新扫码。"
        : sessionEnd.message;
      if (samples[0]) {
        samples[0].searchWarning = [samples[0].searchWarning, tail]
          .filter(Boolean)
          .join(" ");
      }
    }
  }

  const analysisRaw = await chatJson<Record<string, unknown>>({
    llm,
    system: `你是爆款笔记结构分析师。根据样本笔记归纳可复用模板（抄结构不抄原文）。
方法论参考：redbook analyze-viral / viral-template、content-intelligence 爆款归因。
只输出 JSON。`,
    user: JSON.stringify({
      contentAngle: keywordResult.contentAngle,
      projectRoot,
      projectName: meta.name,
      productUnderstanding: keywordResult.productUnderstanding,
      sellingPoints: sellingPoints.slice(0, 8),
      samples: samples.map((s) => ({
        keyword: s.keyword,
        topNotes: s.notes.slice(0, 8).map((n) => ({
          title: n.title,
          desc: n.desc.slice(0, 200),
          likes: n.likes,
          collects: n.collects,
        })),
        warning: s.searchWarning,
      })),
      outputShape: {
        summary: "200字以内",
        playbook: {
          titlePatterns: ["示例标题1"],
          openingHooks: ["钩子1"],
          bodyStructure: ["段落结构1"],
          ctaPatterns: ["评论引流1"],
          tagStrategy: ["标签策略1"],
          coverTips: ["封面建议1"],
          avoid: ["避免1"],
        },
      },
    }),
  });

  const analysis = parseAnalysisLlmPayload(analysisRaw);

  const report: ViralStructureReport = {
    generatedAt: new Date().toISOString(),
    projectRoot,
    projectName: meta.name,
    xhsMcpRequested: useXhsMcp,
    xhsMcpEnabled: useXhsMcp && mcpOnline,
    mcpUrl: useXhsMcp ? mcpUrl : undefined,
    xhsMcpSessionEnd: sessionEnd,
    keywords: keywordResult.keywords,
    expandedKeywords: keywordResult.expandedKeywords,
    productUnderstanding: keywordResult.productUnderstanding,
    samples,
    playbook: analysis.playbook,
    rawLlmNotes: analysis.summary,
  };

  const dir = path.join(projectRoot, ".project-matrix", "research");
  await mkdir(dir, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);
  const jsonPath = path.join(dir, `viral-${stamp}.json`);
  const mdPath = path.join(dir, `viral-${stamp}.md`);

  await writeFile(jsonPath, JSON.stringify(report, null, 2), "utf-8");
  await writeFile(mdPath, formatResearchMarkdown(report, analysis.summary), "utf-8");

  return { reportPath: jsonPath, markdownPath: mdPath, report };
}

function formatResearchMarkdown(r: ViralStructureReport, summary: string): string {
  const lines: string[] = [
    `# 爆款结构调研 · ${r.projectName}`,
    ``,
    `**项目路径**: \`${r.projectRoot}\``,
    `**数据来源**: 深度扫描该目录（README、docs、package.json、路由线索）`,
    ``,
    `生成时间: ${r.generatedAt}`,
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
    ``,
  ];

  const pu = r.productUnderstanding;
  if (pu) {
    lines.push(
      `## 产品理解（AI 归纳）`,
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

  const categoryLabels: Record<string, string> = {
    documented: "文档已有词",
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
      lines.push(
        `- **${n.title}** | 赞 ${n.likes} 藏 ${n.collects}`,
        `  ${n.desc.slice(0, 120)}${n.desc.length > 120 ? "…" : ""}`,
        ``
      );
    }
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
