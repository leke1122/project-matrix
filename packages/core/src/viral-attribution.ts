import type { XhsSearchNote } from "./adapters/xhs-search.js";
import { formatXhsNoteTypeLabel } from "./adapters/xhs-note-meta.js";
import type { LlmConfig } from "./llm.js";
import { chatJson } from "./llm.js";
import type { ProductUnderstanding } from "./keyword-strategy.js";
import { unwrapLlmRecord } from "./keyword-strategy.js";

export interface ViralNoteInsight {
  noteId?: string;
  title: string;
  url?: string;
  noteType: string;
  /** 0–100 模型推断的爆款潜力（非官方数据） */
  viralScore?: number;
  /** 主要爆点：title | content | cover | video | engagement | mixed */
  primaryDriver: string;
  drivers: string[];
  titleHook: string;
  contentStrengths: string[];
  visualNotes: string[];
  weaknesses: string[];
  replicationTip: string;
}

export interface ReplicationPlan {
  recommendedFormat: "image" | "video" | "either";
  rationale: string;
  titleFormulas: string[];
  structureSteps: string[];
  coverOrThumbnail: string[];
  mustHaveElements: string[];
  avoid: string[];
  projectFit: string;
}

function asStrings(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.map((x) => String(x).trim()).filter(Boolean);
}

function pickTopNotes(samples: Array<{ keyword: string; notes: XhsSearchNote[] }>, max = 12): XhsSearchNote[] {
  const scored: Array<{ note: XhsSearchNote; score: number }> = [];
  for (const s of samples) {
    for (const n of s.notes) {
      const score = n.collects * 2 + n.likes + n.comments * 0.3;
      scored.push({ note: n, score });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  const out: XhsSearchNote[] = [];
  for (const { note } of scored) {
    const key = (note.noteId || note.title).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(note);
    if (out.length >= max) break;
  }
  return out;
}

export async function analyzeViralAttribution(input: {
  llm: LlmConfig;
  samples: Array<{ keyword: string; notes: XhsSearchNote[] }>;
  productUnderstanding: ProductUnderstanding;
  contentAngle: string;
  projectName: string;
}): Promise<{
  insights: ViralNoteInsight[];
  replicationPlan: ReplicationPlan;
}> {
  const topNotes = pickTopNotes(input.samples, 10);
  if (topNotes.length === 0) {
    return {
      insights: [],
      replicationPlan: {
        recommendedFormat: "image",
        rationale: "无小红书样本，建议先完成 MCP 搜索或手动粘贴 2～3 条爆款链接后再分析。",
        titleFormulas: [],
        structureSteps: [],
        coverOrThumbnail: [],
        mustHaveElements: [],
        avoid: [],
        projectFit: input.contentAngle || input.productUnderstanding.oneLinePitch,
      },
    };
  }

  const raw = await chatJson<Record<string, unknown>>({
    llm: input.llm,
    system: `你是小红书爆款归因分析师。根据搜索样本的标题、摘要、互动数据（赞藏评）推断「为什么火」，并给出可复刻建议。

重要限制（必须在 replicationPlan 中体现）：
- 你只能看到标题与文字摘要，看不到真实封面图与视频画面；visualNotes 只能根据标题/摘要/笔记类型做合理推测，并注明「未看图，推断」。
- primaryDriver 只能是：title | content | cover | video | engagement | mixed 之一。
- 结合用户项目产品理解，输出 replicationPlan（最佳复刻方案），不要抄原文。

只输出 JSON。`,
    user: JSON.stringify({
      projectName: input.projectName,
      contentAngle: input.contentAngle,
      productUnderstanding: input.productUnderstanding,
      notes: topNotes.map((n) => ({
        noteId: n.noteId,
        title: n.title,
        desc: n.desc.slice(0, 400),
        noteType: formatXhsNoteTypeLabel(n.noteType ?? "unknown"),
        url: n.url,
        likes: n.likes,
        collects: n.collects,
        comments: n.comments,
        author: n.author,
      })),
      outputShape: {
        insights: [
          {
            noteId: "",
            title: "",
            url: "",
            noteType: "图文",
            viralScore: 75,
            primaryDriver: "title",
            drivers: ["标题痛点清晰", "收藏率高"],
            titleHook: "钩子概括",
            contentStrengths: ["结构优点"],
            visualNotes: ["封面推断：…（未看图）"],
            weaknesses: ["可改进点"],
            replicationTip: "我们如何借鉴一条",
          },
        ],
        replicationPlan: {
          recommendedFormat: "image",
          rationale: "为什么建议图文或视频",
          titleFormulas: ["标题公式1"],
          structureSteps: ["正文步骤1"],
          coverOrThumbnail: ["封面/首帧建议"],
          mustHaveElements: ["必备元素"],
          avoid: ["避免项"],
          projectFit: "如何结合本项目交付物",
        },
      },
    }),
  });

  const o = unwrapLlmRecord(raw, ["result", "analysis", "data"]);
  const insightsRaw = Array.isArray(o.insights) ? o.insights : [];
  const insights: ViralNoteInsight[] = insightsRaw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const x = item as Record<string, unknown>;
      const title = String(x.title ?? "").trim();
      if (!title) return null;
      return {
        noteId: String(x.noteId ?? ""),
        title,
        url: String(x.url ?? ""),
        noteType: String(x.noteType ?? "未知"),
        viralScore:
          typeof x.viralScore === "number"
            ? Math.round(x.viralScore)
            : undefined,
        primaryDriver: String(x.primaryDriver ?? "mixed"),
        drivers: asStrings(x.drivers),
        titleHook: String(x.titleHook ?? ""),
        contentStrengths: asStrings(x.contentStrengths),
        visualNotes: asStrings(x.visualNotes),
        weaknesses: asStrings(x.weaknesses),
        replicationTip: String(x.replicationTip ?? ""),
      };
    })
    .filter((x): x is ViralNoteInsight => x !== null);

  const rpRaw =
    o.replicationPlan && typeof o.replicationPlan === "object"
      ? (o.replicationPlan as Record<string, unknown>)
      : {};

  const fmt = String(rpRaw.recommendedFormat ?? "either").toLowerCase();
  const recommendedFormat: ReplicationPlan["recommendedFormat"] =
    fmt.includes("video") ? "video" : fmt.includes("image") ? "image" : "either";

  const replicationPlan: ReplicationPlan = {
    recommendedFormat,
    rationale: String(rpRaw.rationale ?? ""),
    titleFormulas: asStrings(rpRaw.titleFormulas),
    structureSteps: asStrings(rpRaw.structureSteps),
    coverOrThumbnail: asStrings(rpRaw.coverOrThumbnail ?? rpRaw.cover),
    mustHaveElements: asStrings(rpRaw.mustHaveElements),
    avoid: asStrings(rpRaw.avoid),
    projectFit: String(rpRaw.projectFit ?? input.contentAngle ?? ""),
  };

  return { insights, replicationPlan };
}

function parseInsightsFromLlm(raw: unknown): ViralNoteInsight[] {
  const insightsRaw = Array.isArray(raw) ? raw : [];
  return insightsRaw
    .map((item) => {
      if (!item || typeof item !== "object") return null;
      const x = item as Record<string, unknown>;
      const title = String(x.title ?? "").trim();
      if (!title) return null;
      return {
        noteId: String(x.noteId ?? ""),
        title,
        url: String(x.url ?? ""),
        noteType: String(x.noteType ?? "未知"),
        viralScore:
          typeof x.viralScore === "number"
            ? Math.round(x.viralScore)
            : undefined,
        primaryDriver: String(x.primaryDriver ?? "mixed"),
        drivers: asStrings(x.drivers),
        titleHook: String(x.titleHook ?? ""),
        contentStrengths: asStrings(x.contentStrengths),
        visualNotes: asStrings(x.visualNotes),
        weaknesses: asStrings(x.weaknesses),
        replicationTip: String(x.replicationTip ?? ""),
      };
    })
    .filter((x): x is ViralNoteInsight => x !== null);
}

function parseReplicationPlanFromLlm(
  rpRaw: Record<string, unknown>,
  fallbackAngle: string
): ReplicationPlan {
  const fmt = String(rpRaw.recommendedFormat ?? "either").toLowerCase();
  const recommendedFormat: ReplicationPlan["recommendedFormat"] =
    fmt.includes("video") ? "video" : fmt.includes("image") ? "image" : "either";
  return {
    recommendedFormat,
    rationale: String(rpRaw.rationale ?? ""),
    titleFormulas: asStrings(rpRaw.titleFormulas),
    structureSteps: asStrings(rpRaw.structureSteps),
    coverOrThumbnail: asStrings(rpRaw.coverOrThumbnail ?? rpRaw.cover),
    mustHaveElements: asStrings(rpRaw.mustHaveElements),
    avoid: asStrings(rpRaw.avoid),
    projectFit: String(rpRaw.projectFit ?? fallbackAngle ?? ""),
  };
}

/** 一次 LLM 调用：playbook + 爆款归因 + 复刻方案（比两次并行更快） */
export async function analyzeResearchCombined(input: {
  llm: LlmConfig;
  samples: Array<{ keyword: string; notes: XhsSearchNote[] }>;
  productUnderstanding: ProductUnderstanding;
  contentAngle: string;
  projectName: string;
  sellingPoints: string[];
  compact?: boolean;
}): Promise<{
  summary: string;
  playbook: {
    titlePatterns: string[];
    openingHooks: string[];
    bodyStructure: string[];
    ctaPatterns: string[];
    tagStrategy: string[];
    coverTips: string[];
    avoid: string[];
  };
  insights: ViralNoteInsight[];
  replicationPlan: ReplicationPlan;
}> {
  const topNotes = pickTopNotes(input.samples, input.compact ? 6 : 10);
  const emptyPlan = (msg: string): ReplicationPlan => ({
    recommendedFormat: "image",
    rationale: msg,
    titleFormulas: [],
    structureSteps: [],
    coverOrThumbnail: [],
    mustHaveElements: [],
    avoid: [],
    projectFit: input.contentAngle || input.productUnderstanding.oneLinePitch,
  });

  const raw = await chatJson<Record<string, unknown>>({
    llm: input.llm,
    system: `你是小红书爆款调研分析师。根据样本笔记与产品理解，一次输出：内容总结、可复用 playbook、爆款归因、本项目复刻方案。
抄结构不抄原文。playbook 每项 2～4 条即可。无样本时 insights 可为空数组。
只输出 JSON。`,
    user: JSON.stringify({
      projectName: input.projectName,
      contentAngle: input.contentAngle,
      productUnderstanding: input.productUnderstanding,
      sellingPoints: input.sellingPoints.slice(0, 6),
      notes: topNotes.map((n) => ({
        title: n.title,
        desc: n.desc.slice(0, input.compact ? 200 : 350),
        noteType: formatXhsNoteTypeLabel(n.noteType ?? "unknown"),
        likes: n.likes,
        collects: n.collects,
        url: n.url,
      })),
      outputShape: {
        summary: "200字以内",
        playbook: {
          titlePatterns: ["标题1"],
          openingHooks: ["钩子1"],
          bodyStructure: ["结构1"],
          ctaPatterns: ["引流1"],
          tagStrategy: ["标签1"],
          coverTips: ["封面1"],
          avoid: ["避免1"],
        },
        insights: [
          {
            title: "",
            primaryDriver: "title",
            drivers: [],
            titleHook: "",
            contentStrengths: [],
            visualNotes: [],
            replicationTip: "",
          },
        ],
        replicationPlan: {
          recommendedFormat: "image",
          rationale: "",
          titleFormulas: [],
          structureSteps: [],
          coverOrThumbnail: [],
          mustHaveElements: [],
          avoid: [],
          projectFit: "",
        },
      },
    }),
  });

  const o = unwrapLlmRecord(raw, ["result", "analysis", "data"]);
  const playbookRaw =
    o.playbook && typeof o.playbook === "object"
      ? (o.playbook as Record<string, unknown>)
      : o;

  const playbook = {
    titlePatterns: asStrings(playbookRaw.titlePatterns ?? o.titlePatterns),
    openingHooks: asStrings(playbookRaw.openingHooks ?? o.openingHooks),
    bodyStructure: asStrings(playbookRaw.bodyStructure ?? o.bodyStructure),
    ctaPatterns: asStrings(playbookRaw.ctaPatterns ?? o.ctaPatterns),
    tagStrategy: asStrings(playbookRaw.tagStrategy ?? o.tagStrategy),
    coverTips: asStrings(playbookRaw.coverTips ?? o.coverTips),
    avoid: asStrings(playbookRaw.avoid ?? o.avoid),
  };

  const summary = String(o.summary ?? o.contentAngle ?? "").trim();
  const insights = parseInsightsFromLlm(o.insights);
  const rpRaw =
    o.replicationPlan && typeof o.replicationPlan === "object"
      ? (o.replicationPlan as Record<string, unknown>)
      : {};

  return {
    summary,
    playbook,
    insights:
      insights.length > 0
        ? insights
        : topNotes.length === 0
          ? []
          : parseInsightsFromLlm([]),
    replicationPlan:
      Object.keys(rpRaw).length > 0
        ? parseReplicationPlanFromLlm(rpRaw, input.contentAngle)
        : emptyPlan("请根据 playbook 手动补充复刻方案"),
  };
}
