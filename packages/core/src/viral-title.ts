import type { MatrixConfig } from "./config.js";
import { resolveLlmConfig, chatJson } from "./llm.js";
import { unwrapLlmRecord } from "./keyword-strategy.js";
import type { ViralStructureReport } from "./research.js";
import { pickTopResearchNotes } from "./load-viral-research.js";
import { EXPERT_XHS_TITLE_FORMULA } from "./expert-persona.js";

export interface ViralTitleBlueprint {
  /** 从调研 + 对标标题归纳的「结构槽位」，如：数字+痛点+结果 */
  structures: string[];
  /** 3 个候选标题 */
  candidates: string[];
  /** 最终选用 */
  chosen: string;
  /** 为何这样写（给 PREVIEW 备注） */
  rationale: string;
}

function extractTitleStructures(topTitles: string[]): string[] {
  const patterns: string[] = [];
  for (const t of topTitles) {
    if (/\d+/.test(t)) patterns.push("含数字/时长/步骤");
    if (/[🔥❗️✅📌]/.test(t)) patterns.push("emoji 强化注意力");
    if (/[？?]/.test(t)) patterns.push("疑问/反问句");
    if (/[!！]/.test(t)) patterns.push("感叹强调");
    if (/教|学会|搞定|分钟|步骤|教程/.test(t)) patterns.push("教程/速成承诺");
    if (/真的|居然|别再|一定要/.test(t)) patterns.push("情绪词+痛点");
    if (/对账|财务|销售|电商|表格|插件/.test(t)) patterns.push("垂类关键词前置");
  }
  return [...new Set(patterns)].slice(0, 6);
}

export async function synthesizeViralTitle(input: {
  config: MatrixConfig;
  research: ViralStructureReport;
  projectName: string;
  postType: string;
  platformName: string;
  maxChars: number;
  brandAudience: string;
  productOneLine?: string;
  expertMode?: boolean;
}): Promise<ViralTitleBlueprint | null> {
  const llm = resolveLlmConfig(input.config);
  if (!llm.enabled || !llm.apiKey) return null;

  const top = pickTopResearchNotes(input.research, 6);
  const structures = extractTitleStructures(top.map((n) => n.title));
  const playbookTitles = input.research.playbook?.titlePatterns ?? [];
  const formulas = input.research.replicationPlan?.titleFormulas ?? [];
  const redbookBlock = input.research.redbookViral?.items
    ?.filter((i: { output: string }) => !i.output.startsWith("失败"))
    .map((i: { command: string; output: string }) => `[${i.command}]\n${i.output.slice(0, 1500)}`)
    .join("\n\n");

  const raw = await chatJson<Record<string, unknown>>({
    llm,
    system: `你是小红书爆款标题策划。任务：根据调研报告与对标高互动标题的「结构」，为本项目写标题。
规则：
1. 学习对标标题的句式结构（数字、emoji、痛点、结果），禁止照抄对标原文。
2. 优先套用调研中的 titlePatterns / titleFormulas。
3. 标题必须体现业务价值（人力黑洞/ROI/效率/利润/对账），禁止「一篇讲完|全功能」等空泛词。
${input.expertMode ? `4. 专家 IP 标题公式：${EXPERT_XHS_TITLE_FORMULA}\n5.` : "4."} 输出 JSON：{ "structures": string[], "candidates": string[3], "chosen": string, "rationale": string }
${input.expertMode ? "6" : "5"}. chosen 长度不超过 ${input.maxChars} 个字符（中文按字计）。`,
    user: JSON.stringify({
      platform: input.platformName,
      maxChars: input.maxChars,
      projectName: input.projectName,
      postType: input.postType,
      audience: input.brandAudience,
      productOneLine: input.productOneLine ?? "",
      playbookTitlePatterns: playbookTitles,
      replicationTitleFormulas: formulas,
      inferredStructuresFromTopNotes: structures,
      topNoteTitles: top.map(
        (n) => `${n.title}（赞${n.likes} 藏${n.collects}）`
      ),
      redbookCliAnalysis: redbookBlock || undefined,
      badExamplesToAvoid: [
        `一篇讲完｜${input.projectName} 全功能`,
        "纯产品名+全功能概览",
      ],
    }),
    temperature: 0.65,
  });

  const o = unwrapLlmRecord(raw, ["title", "result"]);
  const candidates = Array.isArray(o.candidates)
    ? o.candidates.map((c) => String(c).trim()).filter(Boolean)
    : [];
  const chosen = String(o.chosen ?? candidates[0] ?? "").trim();
  if (!chosen) return null;

  return {
    structures: Array.isArray(o.structures)
      ? o.structures.map((s) => String(s).trim()).filter(Boolean)
      : structures,
    candidates: candidates.length ? candidates.slice(0, 3) : [chosen],
    chosen: chosen.slice(0, input.maxChars),
    rationale: String(o.rationale ?? "").trim(),
  };
}
