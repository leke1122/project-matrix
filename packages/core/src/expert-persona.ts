import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";

/** 从场景目录向上查找含 project-matrix.config.json 的 Matrix 根目录 */
export function findMatrixRootFromPath(startDir: string): string {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 8; i++) {
    if (existsSync(path.join(dir, "project-matrix.config.json"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(startDir);
}
import type { MatrixConfig } from "./config.js";
import type { BrandProfile, PlatformId } from "./types.js";
import { resolveExpertWorkspaceRoot } from "./expert-scenario.js";

const PROMPT_FILES = {
  global: "00-global-persona.md",
  xiaohongshu: "01-xiaohongshu.md",
  wechat: "02-wechat.md",
  vocabulary: "03-vocabulary.md",
} as const;

export type ExpertPromptSlice = keyof typeof PROMPT_FILES;

/** 内嵌兜底（文件缺失时使用） */
const FALLBACK_GLOBAL = `你是 15 年 cross-industry 数据逻辑老兵 / 中小企业「效能重构师」/ 务实数字化工具买手。
倡导工具插座思维：飞书多维表、n8n、影刀、智序签单等轻量工具拼装业务管道，打通数据孤岛；只算账不谈技术。
变现：慷慨提供工具链+沙盘引流 → 点透自行搭建风险 → 引导私信智序AIGC空间定制落地。`;

const FALLBACK_XHS = `小红书：≤20字标题【人群+冲突数字+降维结果】；五段式正文（痛点→算账→工具插座解药→Mermaid/红绿灯→评论扣1领清单）；Emoji分段；禁止技术词。`;

const FALLBACK_WECHAT = `公众号：微型白皮书（乱象引子→隐性薪酬精算→积木工具链→Mermaid流程图→商业收拢与定制咨询）；专业少emoji；1500～4000字。`;

export function resolveExpertPromptsDir(
  matrixRoot: string,
  config: MatrixConfig
): string {
  const custom = config.expert?.promptsDir?.trim();
  if (custom) return path.resolve(matrixRoot, custom);
  const ws = config.expert?.workspaceDir?.trim() || "expert-ip";
  return path.join(matrixRoot, ws, "prompts");
}

export function isExpertProjectRoot(
  projectRoot: string,
  config: MatrixConfig,
  matrixRoot?: string
): boolean {
  if (config.expert?.enabled === false) return false;
  const wsName = config.expert?.workspaceDir?.trim() || "expert-ip";
  const normalized = path.normalize(projectRoot);
  if (normalized.includes(path.normalize(wsName))) return true;
  if (matrixRoot) {
    const expertBase = resolveExpertWorkspaceRoot(matrixRoot, config);
    const resolved = path.resolve(projectRoot);
    return (
      resolved === expertBase ||
      resolved.startsWith(expertBase + path.sep)
    );
  }
  return false;
}

/** 专家 IP 品牌（覆盖默认 brand，用于 expert-ip 工作区） */
export function resolveExpertBrand(config: MatrixConfig): BrandProfile {
  const p = config.expert?.persona;
  return {
    name: p?.name ?? "效能重构师",
    author: p?.author ?? config.expert?.ctaBrand ?? "智序AIGC空间",
    tone:
      p?.tone ??
      "清醒犀利、只算账不谈技术、工具插座思维、案例与沙盘导向",
    audience:
      p?.audience ??
      "中小企业主、外贸老板、超级个体；公众号侧为制造/模具/机电等行业老板",
  };
}

const promptCache = new Map<string, string>();

export async function loadExpertPromptMarkdown(
  matrixRoot: string,
  config: MatrixConfig,
  slice: ExpertPromptSlice
): Promise<string> {
  const cacheKey = `${matrixRoot}:${slice}`;
  const cached = promptCache.get(cacheKey);
  if (cached) return cached;

  const dir = resolveExpertPromptsDir(matrixRoot, config);
  const filePath = path.join(dir, PROMPT_FILES[slice]);
  let text = "";
  if (existsSync(filePath)) {
    try {
      text = (await readFile(filePath, "utf-8")).trim();
    } catch {
      text = "";
    }
  }
  if (!text) {
    const fb: Record<ExpertPromptSlice, string> = {
      global: FALLBACK_GLOBAL,
      xiaohongshu: FALLBACK_XHS,
      wechat: FALLBACK_WECHAT,
      vocabulary: "",
    };
    text = fb[slice];
  }
  promptCache.set(cacheKey, text);
  return text;
}

export function buildExpertPersonaSystemBlock(config: MatrixConfig): string {
  const tagline = config.expert?.tagline?.trim() ?? "";
  const hook = config.expert?.commercialHook?.trim() ?? "";
  const cta = config.expert?.ctaBrand?.trim() ?? "智序AIGC空间";
  const brand = resolveExpertBrand(config);
  return [
    `【专家 IP】${brand.name}（${brand.author}）`,
    tagline ? `定位：${tagline}` : "",
    `语气：${brand.tone}`,
    `受众：${brand.audience}`,
    hook ? `商业钩子：${hook}` : "",
    `引流收口：${cta} · 定制落地搭建服务`,
  ]
    .filter(Boolean)
    .join("\n");
}

export async function buildExpertLlmSystemPrefix(input: {
  matrixRoot: string;
  config: MatrixConfig;
  platform?: PlatformId;
  includeVocabulary?: boolean;
}): Promise<string> {
  const global = await loadExpertPromptMarkdown(
    input.matrixRoot,
    input.config,
    "global"
  );
  const parts = [buildExpertPersonaSystemBlock(input.config), "", global];

  if (input.platform === "xiaohongshu") {
    parts.push(
      "",
      await loadExpertPromptMarkdown(
        input.matrixRoot,
        input.config,
        "xiaohongshu"
      )
    );
  } else if (input.platform === "wechat") {
    parts.push(
      "",
      await loadExpertPromptMarkdown(input.matrixRoot, input.config, "wechat")
    );
  }

  if (input.includeVocabulary !== false) {
    const vocab = await loadExpertPromptMarkdown(
      input.matrixRoot,
      input.config,
      "vocabulary"
    );
    if (vocab) parts.push("", vocab);
  }

  return parts.filter(Boolean).join("\n");
}

export const EXPERT_XHS_TITLE_FORMULA =
  "【痛点人群/行业】+【冲突/具体数字】+【降维结果】，≤20字，禁止空泛「全功能」「一篇讲完」";

export const EXPERT_FORBIDDEN_TECH_TERMS = [
  "API",
  "Webhook",
  "Docker",
  "npm",
  "GET ",
  "POST ",
  "REST",
  "向量库",
  "RAG",
  "Embedding",
];
