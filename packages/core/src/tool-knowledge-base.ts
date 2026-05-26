/**
 * GitHub 工具知识库：存储已评估的互联网应用能力，场景2 与互联网新工具综合选型
 */
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { MatrixConfig } from "./config.js";
import type { LlmConfig } from "./llm.js";
import { chatJson } from "./llm.js";
import { unwrapLlmRecord } from "./keyword-strategy.js";
import { fetchWithTimeout } from "./fetch-timeout.js";
import { searchWebKeywordMulti, webItemsToResearchNotes } from "./adapters/web-research.js";
import type { XhsSearchNote } from "./adapters/xhs-search.js";

export interface ToolKnowledgeEntry {
  id: string;
  name: string;
  category: string;
  costTier: "免费" | "低" | "中" | "高";
  capabilities: string[];
  scenarios: string[];
  url?: string;
  notes?: string;
  /** 1-5 性价比主观分两种 */
  valueScore?: number;
  closedLoop?: boolean;
  lastReviewed?: string;
}

export interface ToolStackRecommendation {
  appName: string;
  role: string;
  costTier: string;
  source: "knowledge-base" | "web-discovery" | "hybrid";
  rationale: string;
  closedLoop: boolean;
  replacesWhat: string;
}

export interface ToolKnowledgeEvaluation {
  scenarioTopic: string;
  matchedFromKb: ToolKnowledgeEntry[];
  webDiscoveries: Array<{ title: string; url: string; snippet: string }>;
  rankedStack: ToolStackRecommendation[];
  evaluationSummary: string;
  kbRepo?: string;
}

export function getToolKnowledgeConfig(config: MatrixConfig, matrixRoot: string) {
  const kb = config.research?.toolKnowledgeBase;
  const localRel = kb?.localPath?.trim() || "expert-ip/tool-knowledge";
  return {
    enabled: kb?.enabled !== false,
    githubRepo: kb?.githubRepo?.trim() ?? "",
    branch: kb?.branch?.trim() || "main",
    indexPath: kb?.indexPath?.trim() || "tools/index.json",
    localPath: kb?.localPath?.trim()
      ? path.resolve(matrixRoot, kb.localPath.trim())
      : path.resolve(matrixRoot, localRel),
    cacheHours: kb?.cacheHours ?? 12,
    maxKbMatches: kb?.maxKbMatches ?? 12,
    maxWebToolQueries: kb?.maxWebToolQueries ?? 3,
  };
}

function scoreEntry(entry: ToolKnowledgeEntry, terms: string[]): number {
  const blob = [
    entry.name,
    entry.category,
    ...entry.capabilities,
    ...entry.scenarios,
    entry.notes ?? "",
  ]
    .join(" ")
    .toLowerCase();
  let score = entry.valueScore ?? 3;
  for (const t of terms) {
    const q = t.toLowerCase().trim();
    if (q.length < 2) continue;
    if (blob.includes(q)) score += 2;
  }
  if (entry.closedLoop) score += 1;
  if (entry.costTier === "免费" || entry.costTier === "低") score += 0.5;
  return score;
}

export async function loadToolKnowledgeIndex(
  config: MatrixConfig,
  matrixRoot: string
): Promise<{ tools: ToolKnowledgeEntry[]; source: string }> {
  const cfg = getToolKnowledgeConfig(config, matrixRoot);
  const cacheDir = path.join(cfg.localPath, ".cache");
  const cacheFile = path.join(cacheDir, "index.json");

  if (existsSync(cacheFile)) {
    try {
      const cached = JSON.parse(await readFile(cacheFile, "utf-8")) as {
        fetchedAt?: string;
        tools?: ToolKnowledgeEntry[];
      };
      const age = cached.fetchedAt
        ? Date.now() - new Date(cached.fetchedAt).getTime()
        : Infinity;
      if (age < cfg.cacheHours * 3600_000 && cached.tools?.length) {
        return { tools: cached.tools, source: "cache" };
      }
    } catch {
      /* refresh */
    }
  }

  const localIndex = path.join(cfg.localPath, cfg.indexPath);
  if (existsSync(localIndex)) {
    const data = JSON.parse(await readFile(localIndex, "utf-8")) as {
      tools?: ToolKnowledgeEntry[];
    };
    const tools = data.tools ?? [];
    await mkdir(cacheDir, { recursive: true });
    await writeFile(
      cacheFile,
      JSON.stringify({ fetchedAt: new Date().toISOString(), tools }, null, 2),
      "utf-8"
    );
    return { tools, source: "local" };
  }

  if (cfg.githubRepo) {
    const [owner, repo] = cfg.githubRepo.split("/");
    if (owner && repo) {
      const rawUrl = `https://raw.githubusercontent.com/${owner}/${repo}/${cfg.branch}/${cfg.indexPath}`;
      const res = await fetchWithTimeout(rawUrl, {}, 20_000);
      if (res.ok) {
        const data = (await res.json()) as { tools?: ToolKnowledgeEntry[] };
        const tools = data.tools ?? [];
        await mkdir(cacheDir, { recursive: true });
        await mkdir(path.dirname(localIndex), { recursive: true });
        await writeFile(localIndex, JSON.stringify({ tools }, null, 2), "utf-8");
        await writeFile(
          cacheFile,
          JSON.stringify({ fetchedAt: new Date().toISOString(), tools }, null, 2),
          "utf-8"
        );
        return { tools, source: `github:${cfg.githubRepo}` };
      }
    }
  }

  return { tools: [], source: "empty" };
}

export function searchToolKnowledgeLocal(
  tools: ToolKnowledgeEntry[],
  scenarioTopic: string,
  extraTerms: string[] = [],
  limit = 12
): ToolKnowledgeEntry[] {
  const terms = [
    scenarioTopic,
    ...extraTerms,
    ...scenarioTopic.split(/[\s,，、/]+/),
  ].filter(Boolean);
  return [...tools]
    .map((t) => ({ t, score: scoreEntry(t, terms) }))
    .filter((x) => x.score > 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.t);
}

export async function discoverNewToolsFromWeb(input: {
  config: MatrixConfig;
  scenarioTopic: string;
  compact?: boolean;
}): Promise<Array<{ title: string; url: string; snippet: string }>> {
  const cfg = getToolKnowledgeConfig(input.config, "");
  const queries = [
    `${input.scenarioTopic} 低代码 工具`,
    `${input.scenarioTopic} SaaS 数字化`,
    `${input.scenarioTopic} AI automation tool`,
  ].slice(0, input.compact ? 2 : cfg.maxWebToolQueries);

  const out: Array<{ title: string; url: string; snippet: string }> = [];
  const seen = new Set<string>();
  for (const q of queries) {
    const { items } = await searchWebKeywordMulti(q, input.config);
    for (const it of items) {
      const k = it.url.toLowerCase();
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ title: it.title, url: it.url, snippet: it.snippet });
    }
  }
  return out.slice(0, 15);
}

export async function evaluateToolStackForScenario(input: {
  llm: LlmConfig;
  config: MatrixConfig;
  matrixRoot: string;
  scenarioTopic: string;
  understanding?: { corePainPoints?: string[]; useScenarios?: string[] };
  compact?: boolean;
}): Promise<ToolKnowledgeEvaluation> {
  const cfg = getToolKnowledgeConfig(input.config, input.matrixRoot);
  const { tools, source } = await loadToolKnowledgeIndex(input.config, input.matrixRoot);
  const extraTerms = [
    ...(input.understanding?.corePainPoints ?? []),
    ...(input.understanding?.useScenarios ?? []),
  ];
  const matchedFromKb = searchToolKnowledgeLocal(
    tools,
    input.scenarioTopic,
    extraTerms,
    cfg.maxKbMatches
  );

  let webDiscoveries: Array<{ title: string; url: string; snippet: string }> = [];
  try {
    webDiscoveries = await discoverNewToolsFromWeb({
      config: input.config,
      scenarioTopic: input.scenarioTopic,
      compact: input.compact,
    });
  } catch {
    webDiscoveries = [];
  }

  const raw = await chatJson<Record<string, unknown>>({
    llm: input.llm,
    system: `你是「工具插座」选型顾问。综合知识库已收录工具 + 互联网新发现，为行业场景给出最具性价比的积木组合。
规则：
- 优先知识库中已验证工具；互联网新工具需标注 source=web-discovery 并说明为何入选
- 必须考虑 costTier、closedLoop、落地难度
- 禁止编造不存在的软件名；知识库有的必须优先引用
- 输出 JSON：{ "rankedStack": [{ "appName","role","costTier","source","rationale","closedLoop","replacesWhat" }], "evaluationSummary": string }`,
    user: JSON.stringify({
      scenarioTopic: input.scenarioTopic,
      painPoints: input.understanding?.corePainPoints,
      kbTools: matchedFromKb,
      webDiscoveries: webDiscoveries.slice(0, 10),
      kbSource: source,
    }),
    temperature: 0.4,
  });

  const o = unwrapLlmRecord(raw, ["evaluation", "result"]);
  const stackRaw = Array.isArray(o.rankedStack) ? o.rankedStack : [];
  const rankedStack: ToolStackRecommendation[] = stackRaw
    .map((item: unknown) => {
      if (!item || typeof item !== "object") return null;
      const r = item as Record<string, unknown>;
      const src = String(r.source ?? "hybrid");
      return {
        appName: String(r.appName ?? r.name ?? ""),
        role: String(r.role ?? ""),
        costTier: String(r.costTier ?? "低"),
        source: (["knowledge-base", "web-discovery", "hybrid"].includes(src)
          ? src
          : "hybrid") as ToolStackRecommendation["source"],
        rationale: String(r.rationale ?? ""),
        closedLoop: r.closedLoop === true,
        replacesWhat: String(r.replacesWhat ?? ""),
      };
    })
    .filter((x): x is ToolStackRecommendation => !!x?.appName);

  return {
    scenarioTopic: input.scenarioTopic,
    matchedFromKb,
    webDiscoveries,
    rankedStack,
    evaluationSummary: String(o.evaluationSummary ?? "").trim(),
    kbRepo: cfg.githubRepo || cfg.localPath,
  };
}

export function toolEvaluationToResearchNotes(
  evaluation: ToolKnowledgeEvaluation
): XhsSearchNote[] {
  const kbNotes = evaluation.matchedFromKb.map((t) => ({
    title: `[知识库] ${t.name}`,
    desc: `${t.category} · ${t.capabilities.join("、")} · ${t.notes ?? ""}`.slice(0, 2000),
    likes: 0,
    collects: 0,
    comments: 0,
    url: t.url ?? "",
    noteType: "image" as const,
    author: "工具知识库",
  }));
  const webNotes = webItemsToResearchNotes(
    evaluation.webDiscoveries.map((w) => ({
      title: w.title,
      url: w.url,
      snippet: w.snippet,
      source: "web-discovery",
    }))
  );
  return [...kbNotes, ...webNotes];
}

export function formatToolEvaluationMarkdown(ev: ToolKnowledgeEvaluation): string {
  const lines = [
    `## 工具知识库 · 性价比积木评估`,
    ``,
    `**场景**：${ev.scenarioTopic}`,
    `**知识库**：${ev.kbRepo ?? "—"}`,
    ``,
    ev.evaluationSummary,
    ``,
    `### 推荐工具栈（综合 KB + 互联网）`,
    ``,
    `| 应用 | 角色 | 成本 | 来源 | 闭环 | 替代 |`,
    `| --- | --- | --- | --- | --- | --- |`,
    ...ev.rankedStack.map(
      (t) =>
        `| ${t.appName} | ${t.role} | ${t.costTier} | ${t.source} | ${t.closedLoop ? "✅" : "⚠️"} | ${t.replacesWhat} |`
    ),
    ``,
    `### 知识库命中（${ev.matchedFromKb.length}）`,
    ...ev.matchedFromKb.map(
      (t) => `- **${t.name}**（${t.costTier}）· ${t.capabilities.slice(0, 4).join("、")}`
    ),
    ``,
  ];
  return lines.join("\n");
}
