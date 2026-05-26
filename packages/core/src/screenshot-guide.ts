import type { SellingPoint } from "./types.js";
import type { ProjectBrief } from "./deep-scan.js";
import type { ReplicationPlan } from "./viral-attribution.js";
import { resolveLlmConfig, chatJson } from "./llm.js";
import type { MatrixConfig } from "./config.js";
import {
  businessModulesFromSellingPoint,
  humanizeCapabilityLabel,
  isTechnicalJargon,
  sellingPointHasTechnicalEvidence,
} from "./business-language.js";
import {
  buildReconciliationPluginScreenshotShots,
  projectLooksLikeReconciliationPlugin,
} from "./screenshot-scenes.js";

export interface ScreenshotShot {
  id: string;
  title: string;
  /** 在项目里去哪截：路由、菜单、页面区域 */
  where: string;
  whatToShow: string;
  why: string;
  suggestedFilename: string;
}

export function buildScreenshotGuideTemplate(input: {
  projectName: string;
  sellingPoint: SellingPoint;
  brief?: Pick<ProjectBrief, "structureHints" | "capabilityHints" | "rootPath">;
  screenshotUrls?: string[];
  replicationPlan?: ReplicationPlan;
  oneLinePitch?: string;
}): { shots: ScreenshotShot[]; markdown: string } {
  const baseUrl =
    input.screenshotUrls?.[0]?.trim() ||
    "飞书多维表内打开插件（勿截 API/后台路由页）";
  const modules = businessModulesFromSellingPoint(input.sellingPoint);

  let shots: ScreenshotShot[] = [];

  if (
    projectLooksLikeReconciliationPlugin({
      projectName: input.projectName,
      projectRoot: input.brief?.rootPath ?? "",
      oneLinePitch: input.oneLinePitch,
    })
  ) {
    shots = buildReconciliationPluginScreenshotShots(baseUrl);
  } else {
    shots.push({
      id: "cover",
      title: "封面 / 首图",
      where: `${baseUrl} · 核心业务界面首屏`,
      whatToShow:
        "1 句业务结果大字 + 产品界面缩略图（客户数据打码），避免纯代码/配置页",
      why: "信息流点击率依赖封面",
      suggestedFilename: "01-cover.png",
    });

    modules.forEach((line, i) => {
      const [head] = line.split(" — ");
      const label =
        humanizeCapabilityLabel(head?.trim() || line.slice(0, 24)) ||
        line.slice(0, 24);
      if (isTechnicalJargon(label)) return;
      shots.push({
        id: `module-${i + 1}`,
        title: label.slice(0, 40),
        where: `${baseUrl} · ${label}`,
        whatToShow: `「${label}」业务闭环 1 屏：操作按钮与结果清晰；客户数据打码`,
        why: `对应卖点「${input.sellingPoint.title}」的交付证明`,
        suggestedFilename: `${String(i + 2).padStart(2, "0")}-${label.slice(0, 12).replace(/[^\w\u4e00-\u9fa5]/g, "")}.png`,
      });
    });
  }

  if (input.replicationPlan?.coverOrThumbnail?.length) {
    shots[0].whatToShow = [
      input.replicationPlan.coverOrThumbnail[0],
      shots[0].whatToShow,
    ].join("；");
  }

  if (!shots.some((s) => s.id === "cta")) {
    shots.push({
      id: "cta",
      title: "结尾 CTA 屏",
      where: `${baseUrl} · 导出/移动端/权限页任选其一`,
      whatToShow: "导出 Excel/PDF 或移动端列表一屏 + 文案「评论/私信领清单」",
      why: "引导互动与私信转化（引流咨询）",
      suggestedFilename: "99-cta.png",
    });
  }

  const markdown = formatScreenshotMarkdown(input.projectName, shots, baseUrl);
  return { shots, markdown };
}

export function formatScreenshotMarkdown(
  projectName: string,
  shots: ScreenshotShot[],
  demoUrl: string
): string {
  const lines = [
    `# 配图 / 截图指引 · ${projectName}`,
    ``,
    `**演示地址**：${demoUrl}`,
    ``,
    `> 发布前请打码：客户名、金额、手机号、内部系统全称。`,
    ``,
  ];
  for (const s of shots) {
    lines.push(
      `## ${s.title}`,
      ``,
      `- **去哪截**：${s.where}`,
      `- **拍什么**：${s.whatToShow}`,
      `- **为什么**：${s.why}`,
      `- **建议文件名**：\`${s.suggestedFilename}\``,
      ``
    );
  }
  return lines.join("\n");
}

/** 可选：用 LLM 根据项目材料细化截图清单（失败则退回模板） */
export async function enhanceScreenshotGuideWithLlm(input: {
  config: MatrixConfig;
  projectName: string;
  sellingPoint: SellingPoint;
  brief: ProjectBrief;
  templateMarkdown: string;
}): Promise<string> {
  const llm = resolveLlmConfig(input.config);
  if (!llm.enabled) return input.templateMarkdown;

  try {
    const raw = await chatJson<{ shots?: ScreenshotShot[]; notes?: string }>({
      llm,
      system: `你是 B2B 数字化交付内容的配图导演。根据项目材料输出截图清单 JSON。
每条必须可执行：去哪截、拍什么、打码注意。面向业务负责人/财务，禁止 API 路径、Docker、环境变量、后台 legal 页。
优先：飞书/多维表侧栏、字段映射、对账结果、导出 Excel。
只输出 JSON：{ "notes": "一句总述", "shots": [{ "id","title","where","whatToShow","why","suggestedFilename" }] }`,
      user: JSON.stringify({
        projectName: input.projectName,
        sellingPoint: input.sellingPoint,
        capabilityHints: input.brief.capabilityHints
          .filter((h) => !isTechnicalJargon(h))
          .slice(0, 12),
        structureHints: input.brief.structureHints.slice(0, 10),
        readmeExcerpt: input.brief.readmeFull.slice(0, 2000),
        templateHint: input.templateMarkdown.slice(0, 1500),
      }),
    });
    const shots = Array.isArray(raw.shots) ? raw.shots : [];
    if (shots.length < 2) return input.templateMarkdown;
    const demo =
      input.config.assets.screenshotUrls[0]?.trim() || "项目演示环境";
    const header = raw.notes ? `> ${raw.notes}\n\n` : "";
    return header + formatScreenshotMarkdown(input.projectName, shots, demo);
  } catch {
    return input.templateMarkdown;
  }
}
