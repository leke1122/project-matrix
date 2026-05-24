import type { SellingPoint } from "./types.js";
import type { ProjectBrief } from "./deep-scan.js";
import type { ReplicationPlan } from "./viral-attribution.js";
import { resolveLlmConfig, chatJson } from "./llm.js";
import type { MatrixConfig } from "./config.js";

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
  brief?: Pick<ProjectBrief, "structureHints" | "capabilityHints">;
  screenshotUrls?: string[];
  replicationPlan?: ReplicationPlan;
}): { shots: ScreenshotShot[]; markdown: string } {
  const baseUrl = input.screenshotUrls?.[0]?.trim() || "http://localhost:5173（或项目 README 中的演示地址）";
  const modules = input.sellingPoint.evidence.slice(0, 8);
  const hints = (input.brief?.structureHints ?? input.brief?.capabilityHints ?? []).slice(0, 6);

  const shots: ScreenshotShot[] = [];

  shots.push({
    id: "cover",
    title: "封面 / 首图",
    where: `${baseUrl} · 登录后首页或核心列表页`,
    whatToShow: "产品 Logo 区 + 1 句业务结果（如「对账从 3 天到 2 小时」）大字，界面缩略图打码",
    why: "信息流点击率依赖封面；避免纯功能截图无文案",
    suggestedFilename: "01-cover.png",
  });

  modules.forEach((line, i) => {
    const [head] = line.split(" — ");
    const label = head?.trim() || line.slice(0, 24);
    const hint = hints[i] || hints[0] || "对应 README/docs 中的功能说明页";
    shots.push({
      id: `module-${i + 1}`,
      title: label.slice(0, 40),
      where: hint.includes("/") || hint.includes("http") ? hint : `${baseUrl} → ${label}`,
      whatToShow: `「${label}」完整流程 1 屏：表单/列表/按钮状态清晰；客户数据打码；必要时 Before/After 拼图`,
      why: `对应卖点「${input.sellingPoint.title}」的交付证明`,
      suggestedFilename: `${String(i + 2).padStart(2, "0")}-${label.slice(0, 12).replace(/[^\w\u4e00-\u9fa5]/g, "")}.png`,
    });
  });

  if (input.replicationPlan?.coverOrThumbnail?.length) {
    shots[0].whatToShow = [
      input.replicationPlan.coverOrThumbnail[0],
      shots[0].whatToShow,
    ].join("；");
  }

  shots.push({
    id: "cta",
    title: "结尾 CTA 屏",
    where: `${baseUrl} · 导出/移动端/权限页任选其一`,
    whatToShow: "导出 Excel/PDF 或移动端列表一屏 + 文案「评论/私信领清单」",
    why: "引导互动与私信转化（引流咨询）",
    suggestedFilename: "99-cta.png",
  });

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
每条必须可执行：去哪截、拍什么、打码注意。面向引流咨询，不要泛娱乐封面。
只输出 JSON：{ "notes": "一句总述", "shots": [{ "id","title","where","whatToShow","why","suggestedFilename" }] }`,
      user: JSON.stringify({
        projectName: input.projectName,
        sellingPoint: input.sellingPoint,
        capabilityHints: input.brief.capabilityHints.slice(0, 12),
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
