import { mkdir, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { MatrixConfig } from "./config.js";
import type { LlmConfig } from "./llm.js";
import { chatJson } from "./llm.js";
import type { ProjectBrief } from "./deep-scan.js";
import type { ProjectMeta, SellingPoint } from "./types.js";
import type { ProductUnderstanding, ExpandedKeyword } from "./keyword-strategy.js";
import { unwrapLlmRecord } from "./keyword-strategy.js";
import type { PlatformKeyword } from "./research-keywords.js";
import type { XhsSearchNote } from "./adapters/xhs-search.js";
import type { ReplicationPlan, ViralNoteInsight } from "./viral-attribution.js";
import {
  buildExpertLlmSystemPrefix,
  resolveExpertBrand,
} from "./expert-persona.js";
import { formatIndustryReportBrief } from "./industry-report.js";

/** 专家引流方案的数据选型原则（写入 prompt 与报告） */
export const EXPERT_DATA_PRINCIPLES = [
  "数据闭环：同一业务对象（订单/工单/物料/成本）只维护一处主数据，下游只读或回写，避免重复录入",
  "拒绝孤岛：禁止 Excel 散落、微信群传表、部门各一套口径各算各的",
  "来源可控：优先 ERP/MES/财务已有系统、经审核的人工录入；不把不可靠爬虫/未验证第三方数据当决策依据",
  "口径一致：老板看板与一线台账用同一套字段定义与计算规则",
  "可审计：关键指标能追溯到单据与时间，支持勾稽与对账",
] as const;

export interface ExpertProductionStep {
  step: string;
  description: string;
  painPoints: string[];
}

export interface ExpertPainAnalysis {
  pain: string;
  rootCause: string;
  businessImpact: string;
  decisionQuestion: string;
}

export interface ExpertBuildingBlock {
  name: string;
  role: string;
  dataSource: string;
  closedLoop: boolean;
  reliability: string;
  costTier: "低" | "中" | "高";
}

export interface ExpertCoreMetric {
  metric: string;
  definition: string;
  targetDirection: string;
  chartType: string;
  ownerRole: string;
}

export interface ExpertChartSuggestion {
  title: string;
  chartType: string;
  dataFields: string[];
  insightForBoss: string;
}

export interface ExpertSolutionPhase {
  phase: string;
  duration: string;
  deliverables: string[];
  expectedEffect: string;
}

export interface ExpertSolutionPlan {
  scenarioTopic: string;
  industry: string;
  summary: string;
  productionFlow: ExpertProductionStep[];
  productionFlowMermaid: string;
  painAnalysis: ExpertPainAnalysis[];
  buildingBlocks: ExpertBuildingBlock[];
  solutionPhases: ExpertSolutionPhase[];
  expectedOutcomes: string[];
  coreMetrics: ExpertCoreMetric[];
  chartSuggestions: ExpertChartSuggestion[];
  contentHooks: string[];
  leadMagnetCta: string;
  dataPrinciplesApplied: string[];
  rejectedDataSources: string[];
  viralContentAngles: string[];
}

export interface ExpertScenarioContext {
  scenarioTopic: string;
  workspaceRoot: string;
  scenarioSlug: string;
  meta: ProjectMeta;
  productUnderstanding: ProductUnderstanding;
  contentAngle: string;
  expandedKeywords: ExpandedKeyword[];
  keywords: PlatformKeyword[];
}

function asStringArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x).trim()).filter(Boolean);
}

function slugifyScenario(topic: string): string {
  const ascii = topic
    .trim()
    .slice(0, 48)
    .replace(/[^\w\u4e00-\u9fff]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return ascii || `scenario-${Date.now()}`;
}

export function resolveExpertWorkspaceRoot(
  matrixRoot: string,
  config: MatrixConfig
): string {
  const rel = config.expert?.workspaceDir?.trim() || "expert-ip";
  return path.resolve(matrixRoot, rel);
}

export function resolveExpertScenarioDir(
  matrixRoot: string,
  config: MatrixConfig,
  scenarioTopic: string
): string {
  const base = resolveExpertWorkspaceRoot(matrixRoot, config);
  return path.join(base, "scenarios", slugifyScenario(scenarioTopic));
}

export async function ensureExpertWorkspace(
  matrixRoot: string,
  config: MatrixConfig,
  scenarioTopic: string
): Promise<string> {
  const workspace = resolveExpertWorkspaceRoot(matrixRoot, config);
  const scenarioDir = resolveExpertScenarioDir(matrixRoot, config, scenarioTopic);
  await mkdir(scenarioDir, { recursive: true });
  const readmePath = path.join(workspace, "README.md");
  if (!existsSync(readmePath)) {
    await writeFile(
      readmePath,
      `# 专家引流工作区

个人 IP 自媒体专用：按「行业 + 场景」做爆款调研与引流内容，不依赖客户代码项目。

## 数据原则

${EXPERT_DATA_PRINCIPLES.map((p) => `- ${p}`).join("\n")}

## 目录

- \`scenarios/\` — 每次调研按场景归档（报告在各自 \`.project-matrix/research/\`）
`,
      "utf-8"
    );
  }
  const scenarioReadme = path.join(scenarioDir, "README.md");
  if (!existsSync(scenarioReadme)) {
    await writeFile(
      scenarioReadme,
      `# ${scenarioTopic.trim()}

> 专家引流场景 · 由 Project Matrix 自动创建

`,
      "utf-8"
    );
  }
  return scenarioDir;
}

export async function analyzeExpertScenario(input: {
  llm: LlmConfig;
  scenarioTopic: string;
  brand: MatrixConfig["brand"];
  personaPrefix?: string;
  compact?: boolean;
}): Promise<ProductUnderstanding & { productionFlowSummary: string }> {
  const personaBlock = input.personaPrefix?.trim()
    ? `${input.personaPrefix.trim()}\n\n---\n\n`
    : "";
  const raw = await chatJson<Record<string, unknown>>({
    llm: input.llm,
    system: `${personaBlock}你是中国中小企业「效能重构师 / 工具插座 / 数据孤岛打通」专家顾问。
任务：根据用户给出的「行业+场景」，归纳该行业在中国的典型生产/业务流程、决策层痛点、一线痛点。
要求：
- 基于中国制造/贸易/服务业的常见实践，不要编造具体企业名
- 面向老板/厂长/财务负责人能听懂的业务语言，禁止堆砌技术名词
- 必须考虑：利润、成本结构、人力效率、交期、质量、库存、对账勾稽
- 数据方案原则：${EXPERT_DATA_PRINCIPLES.join("；")}
输出 JSON：
{
  "oneLinePitch": string,
  "targetUsers": string[],
  "corePainPoints": string[],
  "useScenarios": string[],
  "coreCapabilities": string[],
  "domainTags": string[],
  "contentAngle": string,
  "forbiddenTopics": string[],
  "productionFlowSummary": string
}`,
    user: JSON.stringify({
      scenarioTopic: input.scenarioTopic,
      expertProfile: input.brand,
      focus: "引流内容前置：先讲清行业流程与痛点，再引出一体化数据方案",
    }),
    temperature: input.compact ? 0.45 : 0.5,
  });
  const o = unwrapLlmRecord(raw, ["scenario", "understanding", "result"]);
  return {
    oneLinePitch: String(o.oneLinePitch ?? o.pitch ?? "").trim(),
    targetUsers: asStringArray(o.targetUsers),
    corePainPoints: asStringArray(o.corePainPoints),
    useScenarios: asStringArray(o.useScenarios),
    coreCapabilities: asStringArray(o.coreCapabilities),
    domainTags: asStringArray(o.domainTags),
    contentAngle: String(o.contentAngle ?? "").trim(),
    forbiddenTopics: asStringArray(o.forbiddenTopics),
    productionFlowSummary: String(o.productionFlowSummary ?? "").trim(),
  };
}

export async function expandExpertScenarioKeywords(input: {
  llm: LlmConfig;
  scenarioTopic: string;
  understanding: ProductUnderstanding;
  personaPrefix?: string;
  compact?: boolean;
}): Promise<{ keywords: ExpandedKeyword[]; contentAngle: string }> {
  const personaBlock = input.personaPrefix?.trim()
    ? `${input.personaPrefix.trim()}\n\n---\n\n`
    : "";
  const raw = await chatJson<Record<string, unknown>>({
    llm: input.llm,
    system: `${personaBlock}你是自媒体选题策划，为「效能重构师」专家 IP 生成小红书/公众号可搜词。
场景：${input.scenarioTopic}
必须生成小红书/公众号可搜到的痛点词、场景词，覆盖：生产管理、成本、利润、人力、对账、数据孤岛。
每个词标注 platform（xiaohongshu/wechat）和 category（aiTraffic/searchIntent/painPoint/scenario/longTail）。
禁止：无关娱乐、纯技术 API 词、项目文件夹名。
输出 JSON：{ "contentAngle": string, "keywords": [{ "term", "platform", "reason", "category", "trafficHint" }] }`,
    user: JSON.stringify({
      scenarioTopic: input.scenarioTopic,
      understanding: input.understanding,
      minKeywords: input.compact ? 10 : 16,
    }),
    temperature: 0.55,
  });
  const o = unwrapLlmRecord(raw, ["keywords", "result"]);
  const list = Array.isArray(o.keywords) ? o.keywords : [];
  const keywords: ExpandedKeyword[] = [];
  for (const item of list) {
    if (!item || typeof item !== "object") continue;
    const r = item as Record<string, unknown>;
    const term = String(r.term ?? r.keyword ?? "").trim();
    if (!term) continue;
    const platformRaw = String(r.platform ?? "xiaohongshu");
    const platform: PlatformKeyword["platform"] = [
      "xiaohongshu",
      "wechat",
      "douyin",
    ].includes(platformRaw)
      ? (platformRaw as PlatformKeyword["platform"])
      : "xiaohongshu";
    const cat = String(r.category ?? "aiTraffic");
    const category = (
      [
        "documented",
        "searchIntent",
        "painPoint",
        "scenario",
        "longTail",
        "aiTraffic",
      ] as const
    ).includes(cat as ExpandedKeyword["category"])
      ? (cat as ExpandedKeyword["category"])
      : "aiTraffic";
    keywords.push({
      term,
      platform,
      reason: String(r.reason ?? ""),
      category,
      trafficHint: String(r.trafficHint ?? "中"),
    });
  }
  return {
    keywords,
    contentAngle: String(o.contentAngle ?? input.understanding.contentAngle ?? "").trim(),
  };
}

export function buildExpertSellingPoint(
  scenarioTopic: string,
  understanding: ProductUnderstanding
): SellingPoint {
  return {
    id: "sp-expert-scenario",
    kind: "overview",
    title: scenarioTopic,
    summary: understanding.oneLinePitch || scenarioTopic,
    evidence: [
      ...understanding.corePainPoints.slice(0, 4),
      ...understanding.useScenarios.slice(0, 3),
    ],
    source: "overview-synthetic",
  };
}

export function buildExpertProjectBrief(
  scenarioTopic: string,
  scenarioDir: string,
  understanding: ProductUnderstanding & { productionFlowSummary?: string }
): ProjectBrief {
  const readmeFull = [
    `# ${scenarioTopic}`,
    "",
    understanding.productionFlowSummary || "",
    "",
    "## 核心痛点",
    ...understanding.corePainPoints.map((p) => `- ${p}`),
  ].join("\n");
  return {
    rootPath: scenarioDir,
    name: scenarioTopic,
    description: understanding.oneLinePitch,
    readmeFull: readmeFull.slice(0, 8000),
    docSnippets: [],
    packageInfo: null,
    capabilityHints: understanding.coreCapabilities.slice(0, 12),
    structureHints: understanding.useScenarios.slice(0, 8),
  };
}

export async function synthesizeExpertSolution(input: {
  llm: LlmConfig;
  scenarioTopic: string;
  understanding: ProductUnderstanding;
  report: {
    playbook: {
      titlePatterns: string[];
      openingHooks: string[];
      bodyStructure: string[];
      ctaPatterns: string[];
      tagStrategy: string[];
      coverTips: string[];
      avoid: string[];
    };
    samples: Array<{ keyword: string; notes: XhsSearchNote[] }>;
    viralInsights?: ViralNoteInsight[];
    replicationPlan?: ReplicationPlan;
    rawLlmNotes?: string;
  };
  brand: MatrixConfig["brand"];
  personaPrefix?: string;
  industryReport?: import("./industry-report.js").IndustryReport;
  compact?: boolean;
}): Promise<ExpertSolutionPlan> {
  const personaBlock = input.personaPrefix?.trim()
    ? `${input.personaPrefix.trim()}\n\n---\n\n`
    : "";
  const topSamples = input.report.samples
    .flatMap((s) => s.notes.map((n) => ({ kw: s.keyword, title: n.title, likes: n.likes, collects: n.collects })))
    .sort((a, b) => b.collects + b.likes - (a.collects + a.likes))
    .slice(0, 12);

  const raw = await chatJson<Record<string, unknown>>({
    llm: input.llm,
    system: `${personaBlock}你是「工具插座 + 数据孤岛打通 + ROI 算账」解决方案架构师，为专家 IP 产出可落地的引流方案报告。
输入含：行业场景理解、平台热帖样本、爆款结构 playbook。
你必须输出：
1) 中国该行业典型生产/管理流程（分步骤）+ Mermaid flowchart TD 流程图代码
2) 痛点→根因→业务影响→老板决策问题
3) 应用积木搭建方案：优先飞书多维表/n8n/影刀/智序签单/Excel+PowerQuery/轻量 BI，标注数据来源、是否闭环、可靠性、成本档（禁止写 API 路径等技术词）
4) 分阶段落地路径与预期效果
5) 老板看板核心指标 + 建议图表类型（利润、成本结构、人力、交期、库存等）
6) 引流内容钩子与评论领资料 CTA

硬性约束（违反则方案不合格）：
${EXPERT_DATA_PRINCIPLES.map((p, i) => `${i + 1}. ${p}`).join("\n")}
明确列出 rejectedDataSources：不可采纳的数据来源类型。

输出 JSON 字段：
scenarioTopic, industry, summary, productionFlow[{step,description,painPoints}],
productionFlowMermaid, painAnalysis[{pain,rootCause,businessImpact,decisionQuestion}],
buildingBlocks[{name,role,dataSource,closedLoop,reliability,costTier}],
solutionPhases[{phase,duration,deliverables,expectedEffect}],
expectedOutcomes[], coreMetrics[{metric,definition,targetDirection,chartType,ownerRole}],
chartSuggestions[{title,chartType,dataFields,insightForBoss}],
contentHooks[], leadMagnetCta, dataPrinciplesApplied[], rejectedDataSources[], viralContentAngles[]`,
    user: JSON.stringify({
      scenarioTopic: input.scenarioTopic,
      expertBrand: input.brand,
      understanding: input.understanding,
      playbook: input.report.playbook,
      replicationPlan: input.report.replicationPlan,
      sampleTitles: topSamples,
      analysisNotes: input.report.rawLlmNotes,
      industryReportBrief: input.industryReport
        ? formatIndustryReportBrief(input.industryReport)
        : undefined,
    }),
    temperature: input.compact ? 0.45 : 0.5,
  });

  const o = unwrapLlmRecord(raw, ["solution", "plan", "result"]);

  const parseBlocks = (key: string): ExpertBuildingBlock[] => {
    const arr = o[key];
    if (!Array.isArray(arr)) return [];
    return arr
      .map((item) => {
        if (!item || typeof item !== "object") return null;
        const r = item as Record<string, unknown>;
        const tier = String(r.costTier ?? "中");
        return {
          name: String(r.name ?? ""),
          role: String(r.role ?? ""),
          dataSource: String(r.dataSource ?? ""),
          closedLoop: r.closedLoop === true,
          reliability: String(r.reliability ?? ""),
          costTier: (["低", "中", "高"].includes(tier) ? tier : "中") as ExpertBuildingBlock["costTier"],
        };
      })
      .filter((x): x is ExpertBuildingBlock => !!x?.name);
  };

  const parseFlow = (): ExpertProductionStep[] => {
    const arr = o.productionFlow;
    if (!Array.isArray(arr)) return [];
    return arr
      .map((item) => {
        if (!item || typeof item !== "object") return null;
        const r = item as Record<string, unknown>;
        return {
          step: String(r.step ?? r.name ?? ""),
          description: String(r.description ?? ""),
          painPoints: asStringArray(r.painPoints),
        };
      })
      .filter((x): x is ExpertProductionStep => !!x?.step);
  };

  return {
    scenarioTopic: input.scenarioTopic,
    industry: String(o.industry ?? input.scenarioTopic).trim(),
    summary: String(o.summary ?? "").trim(),
    productionFlow: parseFlow(),
    productionFlowMermaid: String(o.productionFlowMermaid ?? "").trim(),
    painAnalysis: Array.isArray(o.painAnalysis)
      ? o.painAnalysis
          .map((item) => {
            if (!item || typeof item !== "object") return null;
            const r = item as Record<string, unknown>;
            return {
              pain: String(r.pain ?? ""),
              rootCause: String(r.rootCause ?? ""),
              businessImpact: String(r.businessImpact ?? ""),
              decisionQuestion: String(r.decisionQuestion ?? ""),
            };
          })
          .filter((x): x is ExpertPainAnalysis => !!x?.pain)
      : [],
    buildingBlocks: parseBlocks("buildingBlocks"),
    solutionPhases: Array.isArray(o.solutionPhases)
      ? o.solutionPhases
          .map((item) => {
            if (!item || typeof item !== "object") return null;
            const r = item as Record<string, unknown>;
            return {
              phase: String(r.phase ?? ""),
              duration: String(r.duration ?? ""),
              deliverables: asStringArray(r.deliverables),
              expectedEffect: String(r.expectedEffect ?? r.effect ?? ""),
            };
          })
          .filter((x): x is ExpertSolutionPhase => !!x?.phase)
      : [],
    expectedOutcomes: asStringArray(o.expectedOutcomes),
    coreMetrics: Array.isArray(o.coreMetrics)
      ? o.coreMetrics
          .map((item) => {
            if (!item || typeof item !== "object") return null;
            const r = item as Record<string, unknown>;
            return {
              metric: String(r.metric ?? ""),
              definition: String(r.definition ?? ""),
              targetDirection: String(r.targetDirection ?? ""),
              chartType: String(r.chartType ?? ""),
              ownerRole: String(r.ownerRole ?? ""),
            };
          })
          .filter((x): x is ExpertCoreMetric => !!x?.metric)
      : [],
    chartSuggestions: Array.isArray(o.chartSuggestions)
      ? o.chartSuggestions
          .map((item) => {
            if (!item || typeof item !== "object") return null;
            const r = item as Record<string, unknown>;
            return {
              title: String(r.title ?? ""),
              chartType: String(r.chartType ?? ""),
              dataFields: asStringArray(r.dataFields),
              insightForBoss: String(r.insightForBoss ?? r.insight ?? ""),
            };
          })
          .filter((x): x is ExpertChartSuggestion => !!x?.title)
      : [],
    contentHooks: asStringArray(o.contentHooks),
    leadMagnetCta: String(o.leadMagnetCta ?? "评论「诊断」领取行业数据闭环清单").trim(),
    dataPrinciplesApplied: asStringArray(o.dataPrinciplesApplied).length
      ? asStringArray(o.dataPrinciplesApplied)
      : [...EXPERT_DATA_PRINCIPLES],
    rejectedDataSources: asStringArray(o.rejectedDataSources),
    viralContentAngles: asStringArray(o.viralContentAngles),
  };
}

export function formatExpertSolutionMarkdown(plan: ExpertSolutionPlan): string {
  const lines: string[] = [
    `## 专家引流 · 一体化解决方案`,
    ``,
    `**场景**: ${plan.scenarioTopic}`,
    `**行业**: ${plan.industry}`,
    ``,
    plan.summary,
    ``,
    `### 数据选型原则（本方案遵循）`,
    ...plan.dataPrinciplesApplied.map((p) => `- ${p}`),
    ``,
    `### 不可采纳的数据来源`,
    ...(plan.rejectedDataSources.length
      ? plan.rejectedDataSources.map((p) => `- ${p}`)
      : ["- 未验证爬虫、口径不明的外部表格、无法审计的口头数据"]),
    ``,
    `## 典型业务流程`,
    ``,
  ];

  if (plan.productionFlowMermaid) {
    lines.push("```mermaid", plan.productionFlowMermaid, "```", "");
  }
  for (const step of plan.productionFlow) {
    lines.push(`### ${step.step}`, "", step.description, "");
    if (step.painPoints.length) {
      lines.push("**环节痛点**:", ...step.painPoints.map((p) => `- ${p}`), "");
    }
  }

  lines.push(`## 痛点与决策层问题`, ``);
  for (const p of plan.painAnalysis) {
    lines.push(
      `### ${p.pain}`,
      `- **根因**: ${p.rootCause}`,
      `- **业务影响**: ${p.businessImpact}`,
      `- **老板会问**: ${p.decisionQuestion}`,
      ``
    );
  }

  lines.push(`## 应用积木搭建方案`, ``);
  lines.push(
    `| 模块 | 作用 | 数据来源 | 闭环 | 可靠性 | 成本 |`,
    `| --- | --- | --- | --- | --- | --- |`
  );
  for (const b of plan.buildingBlocks) {
    lines.push(
      `| ${b.name} | ${b.role} | ${b.dataSource} | ${b.closedLoop ? "✅" : "❌"} | ${b.reliability} | ${b.costTier} |`
    );
  }
  lines.push(``);

  lines.push(`## 分阶段落地`, ``);
  for (const ph of plan.solutionPhases) {
    lines.push(
      `### ${ph.phase}（${ph.duration}）`,
      ...ph.deliverables.map((d) => `- ${d}`),
      `**预期效果**: ${ph.expectedEffect}`,
      ``
    );
  }

  lines.push(`## 预期效果`, ...plan.expectedOutcomes.map((o) => `- ${o}`), ``);

  lines.push(`## 核心数据指标（老板看板）`, ``);
  lines.push(
    `| 指标 | 定义 | 方向 | 图表 | 负责人 |`,
    `| --- | --- | --- | --- | --- |`
  );
  for (const m of plan.coreMetrics) {
    lines.push(
      `| ${m.metric} | ${m.definition} | ${m.targetDirection} | ${m.chartType} | ${m.ownerRole} |`
    );
  }
  lines.push(``);

  lines.push(`## 建议图表分析`, ``);
  for (const c of plan.chartSuggestions) {
    lines.push(
      `### ${c.title}`,
      `- **图表**: ${c.chartType}`,
      `- **字段**: ${c.dataFields.join("、")}`,
      `- **决策洞察**: ${c.insightForBoss}`,
      ``
    );
  }

  lines.push(`## 引流内容钩子`, ...plan.contentHooks.map((h) => `- ${h}`), ``);
  lines.push(`## 爆款角度建议`, ...plan.viralContentAngles.map((a) => `- ${a}`), ``);
  lines.push(`**引流 CTA**: ${plan.leadMagnetCta}`, ``);

  return lines.join("\n");
}

export async function buildExpertScenarioContext(input: {
  matrixRoot: string;
  config: MatrixConfig;
  scenarioTopic: string;
  llm: LlmConfig;
  compact?: boolean;
}): Promise<ExpertScenarioContext> {
  const topic = input.scenarioTopic.trim();
  const scenarioDir = await ensureExpertWorkspace(
    input.matrixRoot,
    input.config,
    topic
  );
  const expertBrand = resolveExpertBrand(input.config);
  const personaPrefix = await buildExpertLlmSystemPrefix({
    matrixRoot: input.matrixRoot,
    config: input.config,
    includeVocabulary: true,
  });
  const understanding = await analyzeExpertScenario({
    llm: input.llm,
    scenarioTopic: topic,
    brand: expertBrand,
    personaPrefix,
    compact: input.compact,
  });
  const expanded = await expandExpertScenarioKeywords({
    llm: input.llm,
    scenarioTopic: topic,
    understanding,
    personaPrefix,
    compact: input.compact,
  });

  const keywords: PlatformKeyword[] = expanded.keywords.map((k) => ({
    term: k.term,
    platform: k.platform,
    reason: k.reason,
  }));

  return {
    scenarioTopic: topic,
    workspaceRoot: resolveExpertWorkspaceRoot(input.matrixRoot, input.config),
    scenarioSlug: slugifyScenario(topic),
    meta: {
      name: topic,
      description: understanding.oneLinePitch,
      rootPath: scenarioDir,
      techStack: [],
      readmeExcerpt: (understanding.productionFlowSummary || topic).slice(0, 1500),
    },
    productUnderstanding: understanding,
    contentAngle: expanded.contentAngle || understanding.contentAngle,
    expandedKeywords: expanded.keywords,
    keywords,
  };
}
