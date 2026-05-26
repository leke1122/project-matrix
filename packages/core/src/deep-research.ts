/**
 * 多轮深度调研管线（Plan → Search → Synthesize）
 * 参考开源范式：dzhng/deep-research · GPT Researcher planner-executor
 */
import type { MatrixConfig } from "./config.js";
import type { LlmConfig } from "./llm.js";
import { chatJson } from "./llm.js";
import { unwrapLlmRecord } from "./keyword-strategy.js";
import type { ProductUnderstanding } from "./keyword-strategy.js";
import {
  searchWebKeyword,
  webItemsToResearchNotes,
  type WebSearchResultItem,
} from "./adapters/web-research.js";
import type { XhsSearchNote } from "./adapters/xhs-search.js";
import {
  type IndustryReport,
  formatIndustryReportMarkdown,
} from "./industry-report.js";
import { buildExpertLlmSystemPrefix } from "./expert-persona.js";
import { EXPERT_DATA_PRINCIPLES } from "./expert-scenario.js";
import {
  evaluateToolStackForScenario,
  formatToolEvaluationMarkdown,
  type ToolKnowledgeEvaluation,
} from "./tool-knowledge-base.js";

export interface DeepResearchPlan {
  title: string;
  subQuestions: Array<{
    id: string;
    question: string;
    searchQueries: string[];
    focus: "pain" | "efficiency" | "profit" | "tools" | "market";
  }>;
}

export interface DeepResearchFinding {
  questionId: string;
  question: string;
  queries: string[];
  items: WebSearchResultItem[];
  synthesis: string;
}

export interface DeepResearchResult {
  plan: DeepResearchPlan;
  findings: DeepResearchFinding[];
  citations: Array<{ title: string; url: string; usedFor: string }>;
  /** 合并进爆款分析的互联网笔记 */
  notes: XhsSearchNote[];
  toolEvaluation?: ToolKnowledgeEvaluation;
  industryReport: IndustryReport;
  industryReportMarkdown: string;
}

export function getDeepResearchConfig(config: MatrixConfig) {
  const dr = config.research?.deepResearch;
  return {
    enabled: dr?.enabled !== false,
    maxSubQuestions: dr?.maxSubQuestions ?? 5,
    queriesPerQuestion: dr?.queriesPerQuestion ?? 2,
    followUpRound: dr?.followUpRound !== false,
    fastModeMaxQuestions: dr?.fastModeMaxQuestions ?? 3,
  };
}

export async function planDeepResearch(input: {
  llm: LlmConfig;
  scenarioTopic: string;
  understanding: ProductUnderstanding;
  personaPrefix?: string;
  maxQuestions?: number;
}): Promise<DeepResearchPlan> {
  const prefix = input.personaPrefix?.trim()
    ? `${input.personaPrefix.trim()}\n\n---\n\n`
    : "";
  const raw = await chatJson<Record<string, unknown>>({
    llm: input.llm,
    system: `${prefix}你是行业深度研究策划师。任务：为「可售卖行业白皮书」制定调研大纲。
必须覆盖：急需痛点、提效路径、提利润算账、低成本工具/应用组合、管理者决策指标。
每个子问题给出 1～2 个中文搜索词（用户会在百度/Google 搜到的表达）。
禁止空泛：要具体到工序、角色、数据口径。
输出 JSON：{
  "title": string,
  "subQuestions": [{ "id": "q1", "question": string, "searchQueries": string[], "focus": "pain"|"efficiency"|"profit"|"tools"|"market" }]
}`,
    user: JSON.stringify({
      scenarioTopic: input.scenarioTopic,
      understanding: {
        oneLinePitch: input.understanding.oneLinePitch,
        corePainPoints: input.understanding.corePainPoints,
        targetUsers: input.understanding.targetUsers,
        useScenarios: input.understanding.useScenarios,
      },
      maxQuestions: input.maxQuestions ?? 5,
    }),
    temperature: 0.45,
  });

  const o = unwrapLlmRecord(raw, ["plan", "result"]);
  const list = Array.isArray(o.subQuestions) ? o.subQuestions : [];
  const subQuestions: DeepResearchPlan["subQuestions"] = [];

  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const queries = Array.isArray(r.searchQueries)
      ? r.searchQueries.map((q) => String(q).trim()).filter(Boolean)
      : [String(r.question ?? input.scenarioTopic).slice(0, 40)];
    const focusRaw = String(r.focus ?? "pain");
    const focus = (
      ["pain", "efficiency", "profit", "tools", "market"] as const
    ).includes(focusRaw as DeepResearchPlan["subQuestions"][0]["focus"])
      ? (focusRaw as DeepResearchPlan["subQuestions"][0]["focus"])
      : "pain";
    subQuestions.push({
      id: String(r.id ?? `q${i + 1}`),
      question: String(r.question ?? "").trim(),
      searchQueries: queries.slice(0, 2),
      focus,
    });
  }

  if (subQuestions.length === 0) {
    subQuestions.push(
      {
        id: "q1",
        question: `${input.scenarioTopic} 行业核心痛点与隐性成本`,
        searchQueries: [`${input.scenarioTopic} 痛点`, `${input.scenarioTopic} 成本`],
        focus: "pain",
      },
      {
        id: "q2",
        question: `${input.scenarioTopic} 数字化工具与提效方案`,
        searchQueries: [`${input.scenarioTopic} 数字化`, `${input.scenarioTopic} 管理系统`],
        focus: "tools",
      },
      {
        id: "q3",
        question: `${input.scenarioTopic} 利润与经营指标`,
        searchQueries: [`${input.scenarioTopic} 利润分析`, `${input.scenarioTopic} 生产管理`],
        focus: "profit",
      }
    );
  }

  return {
    title: String(o.title ?? `${input.scenarioTopic} · 行业深度研究报告`).trim(),
    subQuestions: subQuestions.slice(0, input.maxQuestions ?? 5),
  };
}

async function synthesizeFinding(input: {
  llm: LlmConfig;
  question: string;
  items: WebSearchResultItem[];
}): Promise<string> {
  if (!input.items.length) return "（本轮未检索到有效网页摘要，以下为框架推断，建议补搜或粘贴资料。）";
  const raw = await chatJson<{ synthesis?: string }>({
    llm: input.llm,
    system: `你是调研分析师。根据网页摘要归纳 3～5 条可写入行业白皮书的要点。
禁止编造具体企业名与未经证实的财务数字；可用「典型团队 N 人」框架。
输出 JSON：{ "synthesis": string }`,
    user: JSON.stringify({
      question: input.question,
      sources: input.items.slice(0, 6).map((x) => ({
        title: x.title,
        url: x.url,
        snippet: x.snippet.slice(0, 400),
      })),
    }),
    temperature: 0.35,
  });
  return String(raw.synthesis ?? "").trim() || input.items[0]?.snippet?.slice(0, 500) || "";
}

export async function executeDeepResearch(input: {
  llm: LlmConfig;
  config: MatrixConfig;
  matrixRoot: string;
  scenarioTopic: string;
  understanding: ProductUnderstanding;
  compact?: boolean;
  personaPrefix?: string;
  useToolKnowledgeBase?: boolean;
}): Promise<DeepResearchResult> {
  const cfg = getDeepResearchConfig(input.config);
  const maxQ = input.compact ? cfg.fastModeMaxQuestions : cfg.maxSubQuestions;
  const personaPrefix =
    input.personaPrefix ??
    (await buildExpertLlmSystemPrefix({
      matrixRoot: input.matrixRoot,
      config: input.config,
      includeVocabulary: true,
    }));

  const plan = await planDeepResearch({
    llm: input.llm,
    scenarioTopic: input.scenarioTopic,
    understanding: input.understanding,
    personaPrefix,
    maxQuestions: maxQ,
  });

  const findings: DeepResearchFinding[] = [];
  const citationMap = new Map<string, { title: string; url: string; usedFor: string }>();
  const allNotes: XhsSearchNote[] = [];

  for (const sq of plan.subQuestions) {
    const items: WebSearchResultItem[] = [];
    const queries = sq.searchQueries.slice(0, cfg.queriesPerQuestion);
    for (const q of queries) {
      try {
        const { items: found } = await searchWebKeyword(q, input.config);
        for (const it of found) {
          if (!items.some((x) => x.url === it.url)) items.push(it);
          if (!citationMap.has(it.url)) {
            citationMap.set(it.url, {
              title: it.title,
              url: it.url,
              usedFor: sq.question.slice(0, 60),
            });
          }
        }
      } catch {
        /* 单 query 失败不阻断 */
      }
    }
    const synthesis = await synthesizeFinding({
      llm: input.llm,
      question: sq.question,
      items,
    });
    findings.push({
      questionId: sq.id,
      question: sq.question,
      queries,
      items,
      synthesis,
    });
    allNotes.push(...webItemsToResearchNotes(items));
  }

  let toolEvaluation: ToolKnowledgeEvaluation | undefined;
  if (input.useToolKnowledgeBase !== false) {
    try {
      toolEvaluation = await evaluateToolStackForScenario({
        llm: input.llm,
        config: input.config,
        matrixRoot: input.matrixRoot,
        scenarioTopic: input.scenarioTopic,
        understanding: input.understanding,
        compact: input.compact,
      });
    } catch {
      toolEvaluation = undefined;
    }
  }

  const industryReport = await synthesizeIndustryReport({
    llm: input.llm,
    config: input.config,
    scenarioTopic: input.scenarioTopic,
    understanding: input.understanding,
    plan,
    findings,
    citations: [...citationMap.values()],
    personaPrefix,
    toolEvaluation,
  });

  let industryReportMarkdown = formatIndustryReportMarkdown(industryReport);
  if (toolEvaluation) {
    industryReportMarkdown += `\n\n---\n\n${formatToolEvaluationMarkdown(toolEvaluation)}`;
  }

  return {
    plan,
    findings,
    citations: [...citationMap.values()],
    notes: allNotes,
    toolEvaluation,
    industryReport,
    industryReportMarkdown,
  };
}

async function synthesizeIndustryReport(input: {
  llm: LlmConfig;
  config: MatrixConfig;
  scenarioTopic: string;
  understanding: ProductUnderstanding;
  plan: DeepResearchPlan;
  findings: DeepResearchFinding[];
  citations: Array<{ title: string; url: string; usedFor: string }>;
  personaPrefix: string;
  toolEvaluation?: ToolKnowledgeEvaluation;
}): Promise<IndustryReport> {
  const raw = await chatJson<Record<string, unknown>>({
    llm: input.llm,
    system: `${input.personaPrefix}

你是「可售卖行业深度报告」主笔。读者是中小企业老板/厂长/财务负责人。
报告必须让人 3 分钟内知道：这个行业急需解决什么、怎么提效、怎么提高利润、用什么应用（飞书多维表/n8n/影刀/智序签单/ERP/BI 等）能实现。
数据原则：${EXPERT_DATA_PRINCIPLES.join("；")}
禁止 API/代码术语；禁止编造具体客户名与未经证实的财务数字。

输出 JSON 字段：
title, industry, executiveSummary, whoShouldRead[],
urgentProblems[{problem,costOfInaction,urgency,whoFeelsIt}],
efficiencyLevers[{name,mechanism,expectedGain,ownerRole}],
profitLevers[{name,mechanism,expectedGain,ownerRole}],
toolStack[{appName,role,costTier,replacesWhat,closedLoop,implementationNote}],
decisionMetrics[{metric,definition,whyItMatters,chartType}],
phasedRoadmap[{phase,duration,deliverables,expectedEffect}],
feasibility{verdict,risks,prerequisites,roiCalculationFrame,recommendedFirstStep},
commercial{idealBuyer,coreDecisionQuestion,upsellToCustom,suggestedProductName},
contentTeaser`,
    user: JSON.stringify({
      scenarioTopic: input.scenarioTopic,
      planTitle: input.plan.title,
      understanding: input.understanding,
      researchFindings: input.findings.map((f) => ({
        question: f.question,
        synthesis: f.synthesis,
        sourceCount: f.items.length,
      })),
      toolStackEvaluation: input.toolEvaluation
        ? {
            rankedStack: input.toolEvaluation.rankedStack,
            summary: input.toolEvaluation.evaluationSummary,
            kbMatches: input.toolEvaluation.matchedFromKb.map((t) => t.name),
            webHits: input.toolEvaluation.webDiscoveries.slice(0, 5).map((w) => w.title),
          }
        : undefined,
      citationCount: input.citations.length,
      ctaBrand: input.config.expert?.ctaBrand ?? "智序AIGC空间",
    }),
    temperature: 0.45,
  });

  const o = unwrapLlmRecord(raw, ["report", "result"]);
  const now = new Date().toISOString();

  const parseArr = <T>(
    key: string,
    mapper: (r: Record<string, unknown>) => T | null
  ): T[] => {
    const arr = o[key];
    if (!Array.isArray(arr)) return [];
    return arr
      .map((item) =>
        item && typeof item === "object" ? mapper(item as Record<string, unknown>) : null
      )
      .filter((x): x is T => x != null);
  };

  const feas = (o.feasibility && typeof o.feasibility === "object"
    ? o.feasibility
    : {}) as Record<string, unknown>;
  const comm = (o.commercial && typeof o.commercial === "object"
    ? o.commercial
    : {}) as Record<string, unknown>;

  return {
    title: String(o.title ?? input.plan.title).trim(),
    scenarioTopic: input.scenarioTopic,
    industry: String(o.industry ?? input.scenarioTopic).trim(),
    generatedAt: now,
    executiveSummary: String(o.executiveSummary ?? "").trim(),
    whoShouldRead: Array.isArray(o.whoShouldRead)
      ? o.whoShouldRead.map((x) => String(x).trim()).filter(Boolean)
      : input.understanding.targetUsers,
    urgentProblems: parseArr("urgentProblems", (r) => ({
      problem: String(r.problem ?? ""),
      costOfInaction: String(r.costOfInaction ?? ""),
      urgency: (["高", "中", "低"].includes(String(r.urgency))
        ? String(r.urgency)
        : "中") as "高" | "中" | "低",
      whoFeelsIt: String(r.whoFeelsIt ?? "管理者"),
    })).filter((x) => x.problem),
    efficiencyLevers: parseArr("efficiencyLevers", (r) => ({
      name: String(r.name ?? ""),
      mechanism: String(r.mechanism ?? ""),
      expectedGain: String(r.expectedGain ?? ""),
      ownerRole: String(r.ownerRole ?? ""),
    })).filter((x) => x.name),
    profitLevers: parseArr("profitLevers", (r) => ({
      name: String(r.name ?? ""),
      mechanism: String(r.mechanism ?? ""),
      expectedGain: String(r.expectedGain ?? ""),
      ownerRole: String(r.ownerRole ?? ""),
    })).filter((x) => x.name),
    toolStack: parseArr("toolStack", (r) => ({
      appName: String(r.appName ?? r.name ?? ""),
      role: String(r.role ?? ""),
      costTier: (["免费", "低", "中", "高"].includes(String(r.costTier))
        ? String(r.costTier)
        : "低") as IndustryReport["toolStack"][0]["costTier"],
      replacesWhat: String(r.replacesWhat ?? ""),
      closedLoop: r.closedLoop === true,
      implementationNote: String(r.implementationNote ?? ""),
    })).filter((x) => x.appName),
    decisionMetrics: parseArr("decisionMetrics", (r) => ({
      metric: String(r.metric ?? ""),
      definition: String(r.definition ?? ""),
      whyItMatters: String(r.whyItMatters ?? ""),
      chartType: String(r.chartType ?? ""),
    })).filter((x) => x.metric),
    phasedRoadmap: parseArr("phasedRoadmap", (r) => ({
      phase: String(r.phase ?? ""),
      duration: String(r.duration ?? ""),
      deliverables: Array.isArray(r.deliverables)
        ? r.deliverables.map((d) => String(d).trim()).filter(Boolean)
        : [],
      expectedEffect: String(r.expectedEffect ?? ""),
    })).filter((x) => x.phase),
    feasibility: {
      verdict: String(feas.verdict ?? "具备可行性，建议分阶段以工具插座方式落地").trim(),
      risks: Array.isArray(feas.risks)
        ? feas.risks.map((x) => String(x).trim()).filter(Boolean)
        : ["数据口径不统一", "一线抵触换系统"],
      prerequisites: Array.isArray(feas.prerequisites)
        ? feas.prerequisites.map((x) => String(x).trim()).filter(Boolean)
        : ["明确主数据口径", "指定业务对接人"],
      roiCalculationFrame: String(
        feas.roiCalculationFrame ??
          "隐性人力小时 × 单价 + 返工/延期损失 − 工具订阅与实施成本"
      ).trim(),
      recommendedFirstStep: String(
        feas.recommendedFirstStep ?? "选 1 条最痛流程做 2 周试点"
      ).trim(),
    },
    citations: input.citations.map((c) => ({
      ...c,
      accessedAt: now.slice(0, 10),
    })),
    commercial: {
      idealBuyer: String(comm.idealBuyer ?? "中小企业老板/厂长").trim(),
      coreDecisionQuestion: String(
        comm.coreDecisionQuestion ??
          `${input.scenarioTopic}：继续靠 Excel/微信群，还是建数据闭环？`
      ).trim(),
      upsellToCustom: String(
        comm.upsellToCustom ??
          `如需防幻觉、可审计的定制落地，联系${input.config.expert?.ctaBrand ?? "智序AIGC空间"}`
      ).trim(),
      suggestedProductName: String(
        comm.suggestedProductName ?? `${input.scenarioTopic} · 行业诊断白皮书`
      ).trim(),
    },
    contentTeaser: String(o.contentTeaser ?? input.understanding.oneLinePitch ?? "").trim(),
  };
}
