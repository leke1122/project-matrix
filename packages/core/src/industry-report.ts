/**
 * 可售卖行业深度报告结构（场景2 · 商业交付物）
 * 设计参考：GPT Researcher / Open Deep Research 的报告章节 + 本项目「工具插座/ROI」人设
 */

export interface IndustryUrgentProblem {
  problem: string;
  /** 不解决的代价（时间/利润/风险） */
  costOfInaction: string;
  /** 高/中/低 */
  urgency: "高" | "中" | "低";
  /** 谁最痛 */
  whoFeelsIt: string;
}

export interface IndustryLever {
  name: string;
  mechanism: string;
  /** 框架性收益描述，禁止编造具体企业数字 */
  expectedGain: string;
  ownerRole: string;
}

export interface IndustryToolRecommendation {
  appName: string;
  /** 在工具链中的角色 */
  role: string;
  costTier: "免费" | "低" | "中" | "高";
  /** 替代什么手工流程 */
  replacesWhat: string;
  /** 是否纳入数据闭环 */
  closedLoop: boolean;
  /** 落地难度 */
  implementationNote: string;
}

export interface IndustryCitation {
  title: string;
  url: string;
  /** 该来源支撑报告哪一部分 */
  usedFor: string;
  accessedAt?: string;
}

export interface IndustryFeasibility {
  verdict: string;
  /** 3～6 条 */
  risks: string[];
  prerequisites: string[];
  /** ROI 算账框架（非具体客户数字） */
  roiCalculationFrame: string;
  /** 建议启动阶段 */
  recommendedFirstStep: string;
}

export interface IndustryCommercialMeta {
  /** ideal buyer persona */
  idealBuyer: string;
  /** 报告解决的核心决策问题 */
  coreDecisionQuestion: string;
  /** 从报告到定制落地的钩子 */
  upsellToCustom: string;
  /** 建议售卖定位（如「行业诊断白皮书」） */
  suggestedProductName: string;
}

/** 完整行业报告（可独立 Markdown 售卖） */
export interface IndustryReport {
  title: string;
  scenarioTopic: string;
  industry: string;
  generatedAt: string;
  /** 1 页 executive summary */
  executiveSummary: string;
  /** 适合谁买/谁读 */
  whoShouldRead: string[];
  urgentProblems: IndustryUrgentProblem[];
  /** 提效杠杆 */
  efficiencyLevers: IndustryLever[];
  /** 提利润杠杆 */
  profitLevers: IndustryLever[];
  toolStack: IndustryToolRecommendation[];
  /** 老板决策看板要点 */
  decisionMetrics: Array<{
    metric: string;
    definition: string;
    whyItMatters: string;
    chartType: string;
  }>;
  phasedRoadmap: Array<{
    phase: string;
    duration: string;
    deliverables: string[];
    expectedEffect: string;
  }>;
  feasibility: IndustryFeasibility;
  citations: IndustryCitation[];
  commercial: IndustryCommercialMeta;
  /** 与引流内容衔接的一句话 */
  contentTeaser: string;
}

export function formatIndustryReportMarkdown(r: IndustryReport): string {
  const lines: string[] = [
    `# ${r.title}`,
    ``,
    `> **行业深度研究报告** · ${r.industry}`,
    `> 生成时间：${r.generatedAt.slice(0, 19).replace("T", " ")}`,
    `> 阅读对象：${r.whoShouldRead.join("、")}`,
    ``,
    `---`,
    ``,
    `## 执行摘要`,
    ``,
    r.executiveSummary,
    ``,
    `**本报告回答的核心问题**：${r.commercial.coreDecisionQuestion}`,
    ``,
    `---`,
    ``,
    `## 一、行业/场景急需解决的问题`,
    ``,
    `> 读者应在 3 分钟内对号入座：「这就是我们现在的坑」。`,
    ``,
  ];

  for (const p of r.urgentProblems) {
    lines.push(
      `### ${p.problem}`,
      `- **不解决的代价**：${p.costOfInaction}`,
      `- **紧迫度**：${p.urgency} · **主要承压角色**：${p.whoFeelsIt}`,
      ``
    );
  }

  lines.push(
    `---`,
    ``,
    `## 二、如何提高效率`,
    ``,
    ...r.efficiencyLevers.flatMap((l) => [
      `### ${l.name}`,
      `- **机制**：${l.mechanism}`,
      `- **预期收益（框架）**：${l.expectedGain}`,
      `- **责任角色**：${l.ownerRole}`,
      ``,
    ]),
    `---`,
    ``,
    `## 三、如何提高利润（算账框架）`,
    ``,
    ...r.profitLevers.flatMap((l) => [
      `### ${l.name}`,
      `- **机制**：${l.mechanism}`,
      `- **算账方式**：${l.expectedGain}`,
      `- **责任角色**：${l.ownerRole}`,
      ``,
    ]),
    `---`,
    ``,
    `## 四、用什么应用实现（工具插座组合）`,
    ``,
    `| 应用/工具 | 角色 | 成本档 | 替代什么 | 闭环 | 落地说明 |`,
    `| --- | --- | --- | --- | --- | --- |`,
    ...r.toolStack.map(
      (t) =>
        `| ${t.appName} | ${t.role} | ${t.costTier} | ${t.replacesWhat} | ${t.closedLoop ? "✅" : "⚠️"} | ${t.implementationNote} |`
    ),
    ``,
    `---`,
    ``,
    `## 五、管理者决策支持（看板指标）`,
    ``,
    ...r.decisionMetrics.flatMap((m) => [
      `### ${m.metric}`,
      `- **定义**：${m.definition}`,
      `- **为何重要**：${m.whyItMatters}`,
      `- **建议图表**：${m.chartType}`,
      ``,
    ]),
    `---`,
    ``,
    `## 六、分阶段落地路径`,
    ``,
    ...r.phasedRoadmap.flatMap((p) => [
      `### ${p.phase}（${p.duration}）`,
      `- **交付物**：${p.deliverables.join("、")}`,
      `- **预期效果**：${p.expectedEffect}`,
      ``,
    ]),
    `---`,
    ``,
    `## 七、可行性结论`,
    ``,
    `**结论**：${r.feasibility.verdict}`,
    ``,
    `**ROI 算账框架**：${r.feasibility.roiCalculationFrame}`,
    ``,
    `**建议第一步**：${r.feasibility.recommendedFirstStep}`,
    ``,
    `### 风险与前置条件`,
    `- **风险**：${r.feasibility.risks.join("；")}`,
    `- **前置条件**：${r.feasibility.prerequisites.join("；")}`,
    ``,
    `---`,
    ``,
    `## 八、参考来源`,
    ``,
    ...r.citations.map(
      (c, i) =>
        `${i + 1}. [${c.title}](${c.url}) — ${c.usedFor}`
    ),
    ``,
    `---`,
    ``,
    `## 商业说明（对内）`,
    ``,
    `- **理想买家**：${r.commercial.idealBuyer}`,
    `- **产品定位**：${r.commercial.suggestedProductName}`,
    `- **定制落地钩子**：${r.commercial.upsellToCustom}`,
    ``,
    `**引流摘要（可改写成小红书/公众号开头）**：${r.contentTeaser}`,
    ``
  );

  return lines.join("\n");
}

export function formatIndustryReportBrief(r: IndustryReport): string {
  return [
    r.executiveSummary,
    ``,
    `**急需解决**：${r.urgentProblems.slice(0, 3).map((p) => p.problem).join("；")}`,
    `**工具组合**：${r.toolStack.slice(0, 4).map((t) => t.appName).join(" + ")}`,
    `**可行性**：${r.feasibility.verdict}`,
  ].join("\n");
}
