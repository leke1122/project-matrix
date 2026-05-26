/**
 * 海外社交平台 LLM 写稿：X / LinkedIn / Facebook
 * 结合深度调研报告与效能重构师英文人设
 */
import type { CampaignBrief, GeneratedContent, PlatformId } from "./types.js";
import type { MatrixConfig } from "./config.js";
import type { ViralStructureReport } from "./research.js";
import { resolveLlmConfig, chatJson } from "./llm.js";
import { unwrapLlmRecord } from "./keyword-strategy.js";
import { resolveBrandEn } from "./generate-en.js";
import { isExpertProjectRoot, findMatrixRootFromPath } from "./expert-persona.js";
import { buildExpertLlmSystemPrefix } from "./expert-persona.js";
import { isOverviewSellingPoint } from "./overview.js";

const INTL_GUIDE: Record<
  "x" | "linkedin" | "facebook",
  { name: string; maxTitle: number; maxBody: number; style: string }
> = {
  x: {
    name: "X (Twitter)",
    maxTitle: 80,
    maxBody: 4000,
    style: "Thread 5-7 posts, each ≤280 chars, hook first, #BuildInPublic",
  },
  linkedin: {
    name: "LinkedIn",
    maxTitle: 120,
    maxBody: 6000,
    style: "Professional B2B post, line breaks, 1 CTA, no hype",
  },
  facebook: {
    name: "Facebook",
    maxTitle: 100,
    maxBody: 5000,
    style: "Business page post, conversational, 2-3 short paragraphs, emoji sparingly",
  },
};

export async function generateIntlDraftWithResearchLlm(input: {
  brief: CampaignBrief;
  platform: "x" | "linkedin" | "facebook";
  config: MatrixConfig;
  research: ViralStructureReport;
}): Promise<GeneratedContent | null> {
  const llm = resolveLlmConfig(input.config);
  if (!llm.enabled || !llm.apiKey) return null;

  const guide = INTL_GUIDE[input.platform];
  const brand = resolveBrandEn(input.brief);
  const isExpert = isExpertProjectRoot(input.brief.projectRoot, input.config);
  const matrixRoot = findMatrixRootFromPath(input.brief.projectRoot);
  const persona = isExpert
    ? await buildExpertLlmSystemPrefix({
        matrixRoot,
        config: input.config,
        includeVocabulary: false,
      })
    : "";

  const overview = isOverviewSellingPoint(input.brief.sellingPoint);
  const ir = input.research.industryReport;

  const raw = await chatJson<Record<string, unknown>>({
    llm,
    system: `${persona ? `${persona}\n\n---\n\n` : ""}You are a B2B efficiency architect writing for ${guide.name}.
Voice: ${brand.tone}. Audience: ${brand.audience}.
Style: ${guide.style}.
Focus: tool-socket stack, ROI, data closed-loop — NO API jargon, NO fake client names.
${input.platform === "x" ? 'Output body as markdown with ### 1/N thread segments, each ≤280 chars.' : ""}
Output JSON: { "title": string, "body": string, "tags": string[] }`,
    user: JSON.stringify({
      platform: guide.name,
      projectOrScenario:
        input.research.scenarioTopic ??
        input.brief.projectName ??
        input.brief.sellingPoint.title,
      postType: overview ? "overview" : "feature",
      executiveSummary: ir?.executiveSummary,
      urgentProblems: ir?.urgentProblems?.slice(0, 3),
      toolStack: ir?.toolStack?.slice(0, 5),
      industryTeaser: ir?.contentTeaser,
      playbookHooks: input.research.playbook?.openingHooks?.slice(0, 3),
      cta: "DM for tool-stack blueprint / custom build",
    }),
    temperature: 0.55,
  });

  const o = unwrapLlmRecord(raw, ["draft", "content", "result"]);
  const title = String(o.title ?? "").trim();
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
  };
}

export function isIntlSocialPlatform(
  p: PlatformId
): p is "x" | "linkedin" | "facebook" {
  return p === "x" || p === "linkedin" || p === "facebook";
}
