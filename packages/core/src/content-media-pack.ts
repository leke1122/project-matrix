/**
 * 自媒体同步输出：配图清单 + 短视频/口播脚本
 * 与行业报告 / 专家方案 / 平台 playbook 对齐
 */
import type { MatrixConfig } from "./config.js";
import { resolveLlmConfig, chatJson } from "./llm.js";
import { unwrapLlmRecord } from "./keyword-strategy.js";
import type { IndustryReport } from "./industry-report.js";
import type { ExpertSolutionPlan } from "./expert-scenario.js";
import type { ContentImageSuggestion } from "./expert-image-guide.js";
import { buildExpertLlmSystemPrefix } from "./expert-persona.js";
import type { PlatformId } from "./types.js";

export interface VideoScriptBeat {
  /** 秒 */
  startSec: number;
  endSec: number;
  visual: string;
  voiceover: string;
  onScreenText?: string;
}

export interface PlatformVideoScript {
  platform: PlatformId;
  title: string;
  durationSec: number;
  format: string;
  hook: string;
  beats: VideoScriptBeat[];
  cta: string;
  brollSuggestions: string[];
  /** ScreenArc / 录屏建议 */
  screenRecordingGuide?: string;
}

export interface ContentMediaPack {
  generatedAt: string;
  scenarioTopic: string;
  imageSuggestions: ContentImageSuggestion[];
  imageMarkdown: string;
  videoScripts: PlatformVideoScript[];
  videoMarkdown: string;
  /** 发布 checklist */
  publishChecklist: string[];
}

export function formatVideoScriptsMarkdown(
  topic: string,
  scripts: PlatformVideoScript[]
): string {
  const lines = [
    `# 视频 / 口播脚本 · ${topic}`,
    ``,
    `> 与配图建议、行业报告同步生成。录屏可用 ScreenArc；口播可用 Edge TTS（config.assets.video）。`,
    ``,
  ];
  for (const s of scripts) {
    lines.push(
      `## ${s.platform === "xiaohongshu" ? "小红书" : s.platform} · ${s.title}`,
      ``,
      `- **时长**：约 ${s.durationSec}s · **形式**：${s.format}`,
      `- **钩子（前 3 秒）**：${s.hook}`,
      `- **CTA**：${s.cta}`,
      s.screenRecordingGuide ? `- **录屏**：${s.screenRecordingGuide}` : "",
      ``,
      `| 时间 | 画面 | 口播 | 字幕 |`,
      `| --- | --- | --- | --- |`,
      ...s.beats.map(
        (b) =>
          `| ${b.startSec}-${b.endSec}s | ${b.visual} | ${b.voiceover} | ${b.onScreenText ?? ""} |`
      ),
      ``,
      `**B-roll 素材**：${s.brollSuggestions.join("；")}`,
      ``
    );
  }
  return lines.filter(Boolean).join("\n");
}

function defaultXhsVideoScript(topic: string): PlatformVideoScript {
  return {
    platform: "xiaohongshu",
    title: `${topic.slice(0, 16)} · 60 秒算账`,
    durationSec: 60,
    format: "竖屏 9:16 · 轮播图切镜 + 可选口播",
    hook: "员工天天加班，老板为什么还不赚钱？",
    beats: [
      {
        startSec: 0,
        endSec: 3,
        visual: "封面大字报",
        voiceover: "先别加人，先把账算清。",
        onScreenText: "人力黑洞",
      },
      {
        startSec: 3,
        endSec: 20,
        visual: "对比表信息图",
        voiceover: "很多团队隐性损耗在这里…",
        onScreenText: "时间与薪酬",
      },
      {
        startSec: 20,
        endSec: 45,
        visual: "Mermaid 沙盘动画",
        voiceover: "工具插座可以这样拼…",
        onScreenText: "工具插座",
      },
      {
        startSec: 45,
        endSec: 60,
        visual: "清单 mockup",
        voiceover: "评论清单，领完整沙盘。",
        onScreenText: "评论「清单」",
      },
    ],
    cta: "评论「清单」领工具链组合",
    brollSuggestions: ["算账表截图", "Mermaid 导出 PNG", "飞书/多维表示意（打码）"],
    screenRecordingGuide: "可选：ScreenArc 录 30s Mermaid 讲解 + 表格局部滚动",
  };
}

export async function generateContentMediaPack(input: {
  matrixRoot: string;
  config: MatrixConfig;
  scenarioTopic: string;
  industryReport?: IndustryReport;
  expertSolution?: ExpertSolutionPlan;
  imageSuggestions: ContentImageSuggestion[];
  imageMarkdown: string;
  platforms?: PlatformId[];
}): Promise<ContentMediaPack> {
  const llm = resolveLlmConfig(input.config);
  const platforms = input.platforms ?? ["xiaohongshu", "wechat"];
  let videoScripts: PlatformVideoScript[] = [];

  if (llm.enabled && llm.apiKey) {
    try {
      const persona = await buildExpertLlmSystemPrefix({
        matrixRoot: input.matrixRoot,
        config: input.config,
        includeVocabulary: false,
      });
      const raw = await chatJson<Record<string, unknown>>({
        llm,
        system: `${persona}

你是短视频与自媒体编导。根据行业报告输出多平台视频/口播脚本 JSON。
小红书：45～90s 竖屏，前 3 秒钩子，禁止技术词。
可选 wechat：90～120s 偏专业口播。
输出 JSON：{ "scripts": [{ "platform","title","durationSec","format","hook","beats":[{startSec,endSec,visual,voiceover,onScreenText}],"cta","brollSuggestions","screenRecordingGuide" }] }`,
        user: JSON.stringify({
          scenarioTopic: input.scenarioTopic,
          executiveSummary: input.industryReport?.executiveSummary,
          urgentProblems: input.industryReport?.urgentProblems?.slice(0, 3),
          toolStack: input.industryReport?.toolStack?.slice(0, 5),
          contentHooks: input.expertSolution?.contentHooks,
          imageTitles: input.imageSuggestions.map((i) => i.title),
          platforms,
        }),
        temperature: 0.5,
      });
      const o = unwrapLlmRecord(raw, ["pack", "result"]);
      const list = Array.isArray(o.scripts) ? o.scripts : [];
      videoScripts = list
        .map((item): PlatformVideoScript | null => {
          if (!item || typeof item !== "object") return null;
          const r = item as Record<string, unknown>;
          const plat = String(r.platform ?? "xiaohongshu") as PlatformId;
          const beatsRaw = Array.isArray(r.beats) ? r.beats : [];
          const beats: VideoScriptBeat[] = [];
          for (const b of beatsRaw) {
            if (!b || typeof b !== "object") continue;
            const x = b as Record<string, unknown>;
            const voiceover = String(x.voiceover ?? "").trim();
            if (!voiceover) continue;
            beats.push({
              startSec: Number(x.startSec ?? 0),
              endSec: Number(x.endSec ?? 5),
              visual: String(x.visual ?? ""),
              voiceover,
              onScreenText: x.onScreenText ? String(x.onScreenText) : undefined,
            });
          }
          if (!beats.length) return null;
          return {
            platform: plat,
            title: String(r.title ?? input.scenarioTopic),
            durationSec: Number(r.durationSec ?? 60),
            format: String(r.format ?? "竖屏"),
            hook: String(r.hook ?? ""),
            beats,
            cta: String(r.cta ?? "评论清单"),
            brollSuggestions: Array.isArray(r.brollSuggestions)
              ? r.brollSuggestions.map((s) => String(s).trim()).filter(Boolean)
              : [],
            screenRecordingGuide: r.screenRecordingGuide
              ? String(r.screenRecordingGuide)
              : undefined,
          };
        })
        .filter((x): x is PlatformVideoScript => x != null);
    } catch {
      videoScripts = [];
    }
  }

  if (!videoScripts.some((s) => s.platform === "xiaohongshu")) {
    videoScripts.unshift(defaultXhsVideoScript(input.scenarioTopic));
  }

  const videoMarkdown = formatVideoScriptsMarkdown(
    input.scenarioTopic,
    videoScripts
  );

  const publishChecklist = [
    "行业报告 Markdown 可单独售卖或作 lead magnet",
    "按配图建议导出 3～4 张小红书轮播图",
    "按视频脚本录制或口播（ScreenArc / 剪映）",
    "生成各平台文字稿后人工审核数字与工具名",
    "发布时挂载评论关键词与智序AIGC空间定制 CTA",
  ];

  return {
    generatedAt: new Date().toISOString(),
    scenarioTopic: input.scenarioTopic,
    imageSuggestions: input.imageSuggestions,
    imageMarkdown: input.imageMarkdown,
    videoScripts,
    videoMarkdown,
    publishChecklist,
  };
}

export function formatContentMediaPackMarkdown(pack: ContentMediaPack): string {
  return [
    `# 内容媒体包 · ${pack.scenarioTopic}`,
    ``,
    `生成时间：${pack.generatedAt.slice(0, 19).replace("T", " ")}`,
    ``,
    `## 发布 Checklist`,
    ...pack.publishChecklist.map((c) => `- [ ] ${c}`),
    ``,
    pack.imageMarkdown,
    ``,
    `---`,
    ``,
    pack.videoMarkdown,
  ].join("\n");
}
