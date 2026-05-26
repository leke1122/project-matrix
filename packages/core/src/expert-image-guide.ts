import type { MatrixConfig } from "./config.js";
import { resolveLlmConfig, chatJson } from "./llm.js";
import { unwrapLlmRecord } from "./keyword-strategy.js";
import type { ExpertSolutionPlan } from "./expert-scenario.js";
import type { ViralStructureReport } from "./research.js";
import { formatScreenshotMarkdown, type ScreenshotShot } from "./screenshot-guide.js";
import { buildExpertLlmSystemPrefix } from "./expert-persona.js";

export interface ContentImageSuggestion {
  id: string;
  /** 主要适用平台 */
  platform: "xiaohongshu" | "wechat" | "both";
  slideIndex: number;
  title: string;
  visualType: string;
  composition: string;
  textOverlay: string;
  assetHint: string;
  why: string;
  suggestedFilename: string;
}

export function buildExpertImageGuideTemplate(input: {
  scenarioTopic: string;
  expertSolution?: ExpertSolutionPlan;
}): { shots: ScreenshotShot[]; suggestions: ContentImageSuggestion[]; markdown: string } {
  const topic = input.scenarioTopic;
  const hooks = input.expertSolution?.contentHooks?.slice(0, 3) ?? [
    "人力黑洞算账",
    "工具插座沙盘",
  ];

  const suggestions: ContentImageSuggestion[] = [
    {
      id: "xhs-cover",
      platform: "xiaohongshu",
      slideIndex: 1,
      title: "封面 · 痛点大字报",
      visualType: "大字报 + 对比色块",
      composition: "左 40% 纯色底 + 右 60% 简化流程缩略图（Mermaid 导出或手绘）",
      textOverlay: hooks[0]?.slice(0, 18) ?? `${topic.slice(0, 12)} · 老板必看`,
      assetHint: "Canva / 稿定设计 / 飞书幻灯片导出 PNG",
      why: "小红书信息流靠首图 3 秒停留",
      suggestedFilename: "xhs-01-cover.png",
    },
    {
      id: "xhs-calc",
      platform: "xiaohongshu",
      slideIndex: 2,
      title: "算账页 · 时间与薪酬黑洞",
      visualType: "对比表格信息图",
      composition: "Before/After 两列：隐性损耗 vs 工具插座后",
      textOverlay: "10 人团队 · 每月浪费多少？",
      assetHint: "多维表格截图或 Excel 图表（数字用框架示例，勿用真实客户数据）",
      why: "对应五段式「无情算账」",
      suggestedFilename: "xhs-02-roi-table.png",
    },
    {
      id: "xhs-mermaid",
      platform: "xiaohongshu",
      slideIndex: 3,
      title: "沙盘图 · 业务管道",
      visualType: "Mermaid 流程图截图",
      composition: "flowchart TD，红绿灯节点标注数据是否闭环",
      textOverlay: "工具插座怎么拼？",
      assetHint: "调研报告中的 Mermaid 代码 → mermaid.live 导出 SVG/PNG",
      why: "高收藏向流程图人群",
      suggestedFilename: "xhs-03-mermaid.png",
    },
    {
      id: "xhs-cta",
      platform: "xiaohongshu",
      slideIndex: 4,
      title: "引流页 · 领清单",
      visualType: "清单 mockup",
      composition: "模糊工具链清单预览 + 大号「评论 清单」",
      textOverlay: "扣 1 领《工具链组合 + 沙盘》",
      assetHint: "Notion/飞书 doc 封面打码预览",
      why: "评论区转化私域",
      suggestedFilename: "xhs-04-cta.png",
    },
    {
      id: "wechat-header",
      platform: "wechat",
      slideIndex: 1,
      title: "公众号头图 · 行业乱象",
      visualType: "横版封面 2.35:1",
      composition: "行业关键词 + 剪影工厂/办公室 + 数据曲线",
      textOverlay: topic.slice(0, 24),
      assetHint: "公众号后台封面图 900×383",
      why: "打开率与转发第一印象",
      suggestedFilename: "mp-01-header.png",
    },
    {
      id: "wechat-whitepaper",
      platform: "wechat",
      slideIndex: 2,
      title: "正文插图 · 白皮书结构",
      visualType: "分栏长图",
      composition: "痛点→精算→积木方案→Mermaid→CTA 五段图标号",
      textOverlay: "微型商业白皮书目录",
      assetHint: "长图可拆成文中 3～5 张插图",
      why: "深度信任人群需要结构感",
      suggestedFilename: "mp-02-outline.png",
    },
  ];

  const shots: ScreenshotShot[] = suggestions.map((s) => ({
    id: s.id,
    title: `[${s.platform === "wechat" ? "公众号" : s.platform === "xiaohongshu" ? "小红书" : "通用"}] ${s.title}`,
    where: s.assetHint,
    whatToShow: `${s.visualType} · ${s.composition} · 叠字：${s.textOverlay}`,
    why: s.why,
    suggestedFilename: s.suggestedFilename,
  }));

  const lines = [
    `# 配图建议 · ${topic}`,
    ``,
    `> 专家 IP 内容配图：非产品截图，侧重信息图、算账表、Mermaid 沙盘、引流清单。发布前勿用未授权客户数据。`,
    ``,
    `## 小红书（建议 3～4 张轮播）`,
    ``,
  ];
  for (const s of suggestions.filter((x) => x.platform !== "wechat")) {
    lines.push(
      `### 第 ${s.slideIndex} 张 · ${s.title}`,
      `- **形式**：${s.visualType}`,
      `- **构图**：${s.composition}`,
      `- **叠字**：${s.textOverlay}`,
      `- **素材**：${s.assetHint}`,
      `- **文件名**：\`${s.suggestedFilename}\``,
      ``
    );
  }
  lines.push(`## 微信公众号`, ``);
  for (const s of suggestions.filter((x) => x.platform !== "xiaohongshu")) {
    lines.push(
      `### ${s.title}`,
      `- **形式**：${s.visualType}`,
      `- **构图**：${s.composition}`,
      `- **叠字**：${s.textOverlay}`,
      `- **素材**：${s.assetHint}`,
      ``
    );
  }

  return {
    shots,
    suggestions,
    markdown: lines.join("\n"),
  };
}

export async function enhanceExpertImageGuideWithLlm(input: {
  matrixRoot: string;
  config: MatrixConfig;
  scenarioTopic: string;
  report: Pick<
    ViralStructureReport,
    "playbook" | "expertSolution" | "productUnderstanding"
  >;
  templateMarkdown: string;
}): Promise<string> {
  const llm = resolveLlmConfig(input.config);
  if (!llm.enabled || !llm.apiKey) return input.templateMarkdown;

  try {
    const persona = await buildExpertLlmSystemPrefix({
      matrixRoot: input.matrixRoot,
      config: input.config,
      includeVocabulary: false,
    });
    const raw = await chatJson<Record<string, unknown>>({
      llm,
      system: `${persona}

你是自媒体配图导演。根据专家引流方案输出配图清单 JSON。
小红书：3～4 张轮播，大字报/算账表/Mermaid/CTA；公众号：头图+文中插图。
禁止：代码截图、API 文档、未打码真实客户数据。
输出 JSON：{ "notes": string, "suggestions": [{ "id","platform","slideIndex","title","visualType","composition","textOverlay","assetHint","why","suggestedFilename" }] }`,
      user: JSON.stringify({
        scenarioTopic: input.scenarioTopic,
        summary: input.report.expertSolution?.summary,
        mermaid: input.report.expertSolution?.productionFlowMermaid?.slice(0, 800),
        contentHooks: input.report.expertSolution?.contentHooks,
        chartSuggestions: input.report.expertSolution?.chartSuggestions,
        playbookCoverTips: input.report.playbook?.coverTips,
        templateHint: input.templateMarkdown.slice(0, 1200),
      }),
      temperature: 0.5,
    });
    const o = unwrapLlmRecord(raw, ["result", "guide"]);
    const list = Array.isArray(o.suggestions) ? o.suggestions : [];
    if (list.length < 2) return input.templateMarkdown;

    const suggestions: ContentImageSuggestion[] = list
      .map((item, i) => {
        if (!item || typeof item !== "object") return null;
        const r = item as Record<string, unknown>;
        const plat = String(r.platform ?? "both");
        const platform = (
          ["xiaohongshu", "wechat", "both"].includes(plat)
            ? plat
            : "both"
        ) as ContentImageSuggestion["platform"];
        return {
          id: String(r.id ?? `img-${i + 1}`),
          platform,
          slideIndex: Number(r.slideIndex ?? i + 1),
          title: String(r.title ?? ""),
          visualType: String(r.visualType ?? ""),
          composition: String(r.composition ?? ""),
          textOverlay: String(r.textOverlay ?? ""),
          assetHint: String(r.assetHint ?? ""),
          why: String(r.why ?? ""),
          suggestedFilename: String(r.suggestedFilename ?? `img-${i + 1}.png`),
        };
      })
      .filter((x): x is ContentImageSuggestion => !!x?.title);

    if (suggestions.length < 2) return input.templateMarkdown;

    const shots: ScreenshotShot[] = suggestions.map((s) => ({
      id: s.id,
      title: s.title,
      where: s.assetHint,
      whatToShow: `${s.visualType} · ${s.composition}`,
      why: s.why,
      suggestedFilename: s.suggestedFilename,
    }));
    const header = o.notes ? `> ${String(o.notes)}\n\n` : "";
    return (
      header +
      formatScreenshotMarkdown(input.scenarioTopic, shots, "专家 IP · 信息图/Mermaid")
    );
  } catch {
    return input.templateMarkdown;
  }
}
