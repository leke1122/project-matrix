import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  applyLlmProviderPreset,
  detectLlmProviderId,
  getLlmProviderPreset,
} from "./llm-providers.js";
import type { BrandProfile, PlatformId } from "./types.js";

const ConfigSchema = z.object({
  brand: z.object({
    name: z.string().default("数字化顾问"),
    author: z.string().default(""),
    tone: z.string().default("专业、案例导向"),
    audience: z.string().default("中小企业数字化负责人"),
  }),
  /** English brand voice for X / LinkedIn (Phase A — manual publish) */
  brandEn: z
    .object({
      name: z.string().default("Digital Delivery Studio"),
      author: z.string().default(""),
      tone: z
        .string()
        .default("Professional, case-study driven, no hype"),
      audience: z
        .string()
        .default(
          "SMB ops leaders evaluating custom spreadsheet / lightweight delivery tools"
        ),
    })
    .default({}),
  projectRoots: z.record(z.string()).default({}),
  /** 按 projectRoots 的 key 覆盖 brand（如 dwdz / wps-quotation） */
  projectBrandOverrides: z
    .record(
      z.object({
        name: z.string().optional(),
        author: z.string().optional(),
        tone: z.string().optional(),
        audience: z.string().optional(),
      })
    )
    .default({}),
  platforms: z
    .object({
      xiaohongshu: z
        .object({
          enabled: z.boolean().default(true),
          /** 默认 MCP（可兼调研） */
          mcpUrl: z.string().default("http://127.0.0.1:18060"),
          /** 调研专用 MCP 地址（建议小号、独立端口），空则沿用 mcpUrl */
          researchMcpUrl: z.string().default(""),
          /** 发布专用 MCP（可选；建议主号手动发，不用 MCP） */
          publishMcpUrl: z.string().default(""),
          /** 本机 xiaohongshu-mcp 安装目录（Windows 二进制） */
          mcpInstallDir: z.string().default("E:\\tools\\xiaohongshu-mcp"),
          /** MCP 主程序文件名 */
          mcpExecutable: z.string().default("xiaohongshu-mcp-windows-amd64.exe"),
          defaultTags: z.array(z.string()).default([]),
          researchMode: z
            .object({
              /** 调研流程仅搜索，禁止走 MCP 发布 */
              searchOnly: z.boolean().default(true),
              /** 每次关键词搜索间隔（毫秒）— 建议 ≥12s 降低风控 */
              delayBetweenSearchesMs: z.number().default(12_000),
              /** 每批最多搜几个词 */
              maxSearchesPerRun: z.number().default(3),
              /** 批次之间的暂停（毫秒），关键词超过一批时使用 */
              batchPauseMs: z.number().default(45_000),
              /** 单次调研最多搜索多少个词（含分批） */
              maxTotalKeywordSearches: z.number().default(12),
              /** 调研结束后清除 MCP cookies；默认 false，避免每次调研都要重新扫码触发风控 */
              logoutAfterResearch: z.boolean().default(false),
            })
            .default({}),
        })
        .default({}),
      wechat: z
        .object({
          enabled: z.boolean().default(true),
          appId: z.string().default(""),
          appSecret: z.string().default(""),
          author: z.string().default(""),
          /** mp-data-console 本地公众号正文库（调研采样） */
          mpDataConsole: z
            .object({
              enabled: z.boolean().default(true),
              apiBaseUrl: z.string().default("http://127.0.0.1:18011"),
              /** 空字符串 = 使用 {matrixRoot}/vendor/mp-data-console */
              installDir: z.string().default(""),
              uiBaseUrl: z.string().default("http://127.0.0.1:5173"),
              /** Matrix 控制台启动时自动拉起公众号库服务 */
              autoStart: z.boolean().default(true),
              /** 单次调研最多用几个词搜本地库 */
              maxKeywordsPerRun: z.number().default(4),
              maxArticlesPerKeyword: z.number().default(5),
              /** 非空时仅在已抓取的对标号内搜（nickname/alias 模糊匹配） */
              benchmarkMpNames: z.array(z.string()).default([]),
            })
            .default({}),
        })
        .default({}),
    })
    .default({}),
  assets: z
    .object({
      screenshotUrls: z.array(z.string()).default([]),
      screenshotPaths: z.array(z.string()).default([]),
      video: z
        .object({
          enabled: z.boolean().default(false),
          ttsProvider: z.string().default("edge"),
          voice: z.string().default("zh-CN-XiaoxiaoNeural"),
        })
        .default({}),
    })
    .default({}),
  workflow: z
    .object({
      mode: z.enum(["semi", "full", "gen_only"]).default("semi"),
      requireConfirmBeforePublish: z.boolean().default(true),
      outputDir: z.string().default(".project-matrix/output"),
      /** 为 true 且已配置 LLM 时，草稿结合最新调研报告由 AI 生成；否则用固定模板 */
      useLlmForDrafts: z.boolean().default(true),
      /** 项目模式写稿也套用 expert 效能重构师人设 */
      useExpertPersonaForProjects: z.boolean().default(false),
      /** 批量规划默认中文平台 */
      defaultPlatforms: z
        .array(z.enum(["xiaohongshu", "wechat", "toutiao", "douyin", "x", "linkedin", "facebook"]))
        .default(["xiaohongshu", "wechat", "toutiao"]),
      /** 勾选「含海外平台」时追加 */
      defaultPlatformsEn: z
        .array(z.enum(["x", "linkedin", "facebook"]))
        .default(["x", "linkedin", "facebook"]),
    })
    .default({}),
  screenarc: z
    .object({
      enabled: z.boolean().default(true),
      appPath: z.string().default(""),
      recordingsDir: z.string().default(""),
    })
    .default({}),
  llm: z
    .object({
      enabled: z.boolean().default(true),
      /** 服务商预设 id，见 llm-providers.ts */
      provider: z.string().default(""),
      baseUrl: z.string().default("https://api.openai.com/v1"),
      apiKey: z.string().default(""),
      model: z.string().default("gpt-4o-mini"),
    })
    .default({}),
  research: z
    .object({
      maxKeywords: z.number().default(5),
      maxNotesPerKeyword: z.number().default(12),
      /** 调研时对 Top 样本拉取笔记详情（更长正文）的次数上限；快速模式为 0 */
      maxNoteDetailFetches: z.number().default(4),
      /** 快速调研：少搜词、合并 AI 轮次，默认开启 */
      fastMode: z.boolean().default(true),
      /** redbook topics 校验（需本机安装 redbook CLI） */
      redbookTopics: z
        .object({
          enabled: z.boolean().default(true),
          /** 0 = 按 fastMode 自动（快速 2 / 完整 3） */
          maxKeywords: z.number().default(0),
          timeoutPerKeywordMs: z.number().default(12_000),
          totalBudgetMs: z.number().default(22_000),
        })
        .default({}),
      /** 互联网公开内容检索（Serper 或 Jina，无需对标号） */
      webSearch: z
        .object({
          enabled: z.boolean().default(true),
          /** auto = 有 apiKey 用 serper + 免费多源；multi = 强制多源合并 */
          provider: z
            .enum(["auto", "serper", "jina", "duckduckgo", "baidu", "multi"])
            .default("auto"),
          apiKey: z.string().default(""),
          freeProviders: z
            .array(z.enum(["duckduckgo", "baidu", "jina"]))
            .default(["duckduckgo", "baidu", "jina"]),
          maxKeywordsPerRun: z.number().default(4),
          maxResultsPerKeyword: z.number().default(5),
          timeoutMs: z.number().default(25_000),
          delayBetweenSearchesMs: z.number().default(1200),
        })
        .default({}),
      /** GitHub / 本地工具知识库（场景2 积木选型） */
      toolKnowledgeBase: z
        .object({
          enabled: z.boolean().default(true),
          /** 如 your-org/tool-stack-kb，留空则仅用 localPath */
          githubRepo: z.string().default(""),
          branch: z.string().default("main"),
          indexPath: z.string().default("tools/index.json"),
          /** 相对 matrix 根，默认 expert-ip/tool-knowledge */
          localPath: z.string().default(""),
          cacheHours: z.number().default(12),
          maxKbMatches: z.number().default(12),
          maxWebToolQueries: z.number().default(3),
        })
        .default({}),
      /** 场景2 · 多轮深度调研 → 可售卖行业报告 */
      deepResearch: z
        .object({
          enabled: z.boolean().default(true),
          maxSubQuestions: z.number().default(5),
          queriesPerQuestion: z.number().default(2),
          followUpRound: z.boolean().default(true),
          fastModeMaxQuestions: z.number().default(3),
        })
        .default({}),
    })
    .default({}),
  /** 专家引流模式：不依赖客户代码项目，按行业+场景调研 */
  expert: z
    .object({
      enabled: z.boolean().default(true),
      /** 相对 matrix 根目录，默认 expert-ip */
      workspaceDir: z.string().default("expert-ip"),
      /** LangGPT 提示词目录；空 = {workspaceDir}/prompts */
      promptsDir: z.string().default(""),
      /** 专家人设补充（写入 AI prompt） */
      tagline: z
        .string()
        .default(
          "工具插座思维 · 只算账不谈技术 · 打通数据孤岛 · 老板可决策的数据闭环"
        ),
      /** 商业钩子（报告与文末 CTA） */
      commercialHook: z
        .string()
        .default(
          "技术壁垒与防幻觉工程 · 接口高门槛 · 引导定制落地搭建"
        ),
      /** 引流收口品牌名 */
      ctaBrand: z.string().default("智序AIGC空间"),
      /** 专家模式默认调研来源（控制台可覆盖） */
      defaultResearchSources: z
        .object({
          xiaohongshu: z.boolean().default(false),
          wechatMp: z.boolean().default(true),
          web: z.boolean().default(true),
          toolKnowledgeBase: z.boolean().default(true),
        })
        .default({}),
      /** 专家 IP 品牌（expert-ip 工作区写稿/调研用） */
      persona: z
        .object({
          name: z.string().default("效能重构师"),
          author: z.string().default("智序AIGC空间"),
          tone: z
            .string()
            .default("清醒犀利、只算账不谈技术、工具插座与沙盘导向"),
          audience: z
            .string()
            .default(
              "中小企业主、外贸老板、超级个体；公众号为制造/模具/机电等行业老板"
            ),
        })
        .default({}),
    })
    .default({}),
});

export type MatrixConfig = z.infer<typeof ConfigSchema>;

/** 按项目路径匹配 projectRoots，应用 projectBrandOverrides */
export function resolveBrandForProject(
  config: MatrixConfig,
  projectRoot: string
): BrandProfile {
  const resolved = path.resolve(projectRoot);
  for (const [key, root] of Object.entries(config.projectRoots ?? {})) {
    if (path.resolve(root) === resolved) {
      const o = config.projectBrandOverrides?.[key];
      if (o) {
        return {
          name: o.name ?? config.brand.name,
          author: o.author ?? config.brand.author,
          tone: o.tone ?? config.brand.tone,
          audience: o.audience ?? config.brand.audience,
        };
      }
    }
  }
  return config.brand;
}

/** 批量规划平台列表：中文默认 + 可选英文 */
export function resolvePlanPlatforms(
  config: MatrixConfig,
  includeEnglish: boolean
): PlatformId[] {
  const cn = [...(config.workflow?.defaultPlatforms ?? ["xiaohongshu", "wechat", "toutiao"])];
  if (!includeEnglish) return cn;
  const en = config.workflow?.defaultPlatformsEn ?? ["x", "linkedin"];
  return [...cn, ...en.filter((p) => !cn.includes(p))];
}

export async function loadConfig(cwd: string): Promise<MatrixConfig> {
  const candidates = [
    path.join(cwd, "project-matrix.config.json"),
    path.join(cwd, "project-matrix.config.example.json"),
  ];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const raw = await readFile(file, "utf-8");
    return ConfigSchema.parse(JSON.parse(raw));
  }
  return ConfigSchema.parse({});
}

export function configFilePath(cwd: string): string {
  return path.join(cwd, "project-matrix.config.json");
}

export async function saveLlmSettings(
  cwd: string,
  input: {
    apiKey?: string;
    baseUrl?: string;
    model?: string;
    provider?: string;
  }
): Promise<MatrixConfig> {
  const file = configFilePath(cwd);
  let config: MatrixConfig;
  if (existsSync(file)) {
    config = ConfigSchema.parse(JSON.parse(await readFile(file, "utf-8")));
  } else {
    config = ConfigSchema.parse({});
  }

  const nextKey = input.apiKey?.trim();
  if (nextKey && nextKey !== "***" && !nextKey.includes("***")) {
    config.llm.apiKey = nextKey;
  }
  const providerId = input.provider?.trim();
  if (providerId && providerId !== "custom") {
    const applied = applyLlmProviderPreset(providerId, input.model?.trim());
    config.llm.provider = applied.provider;
    config.llm.baseUrl = applied.baseUrl;
    config.llm.model = applied.model;
  } else {
    if (providerId) config.llm.provider = "custom";
    if (input.baseUrl?.trim()) {
      config.llm.baseUrl = input.baseUrl.trim().replace(/\/$/, "");
      if (!config.llm.provider) {
        config.llm.provider = detectLlmProviderId(config.llm.baseUrl);
      }
    }
    if (input.model?.trim()) {
      config.llm.model = input.model.trim();
    }
  }
  config.llm.enabled = true;

  await writeFile(file, JSON.stringify(config, null, 2) + "\n", "utf-8");
  return config;
}

export function resolveProjectRoot(
  config: MatrixConfig,
  projectRoot?: string,
  alias?: string
): string {
  if (projectRoot) return path.resolve(projectRoot);
  if (alias && config.projectRoots[alias]) {
    return path.resolve(config.projectRoots[alias]);
  }
  return process.cwd();
}

const DEFAULT_XHS_MCP_URL = "http://127.0.0.1:18060";

export function resolveXhsMcpUrl(config: MatrixConfig): string {
  const url = config.platforms?.xiaohongshu?.mcpUrl?.trim();
  return url || DEFAULT_XHS_MCP_URL;
}

/** 调研用小号 MCP（可与发布分离） */
export function resolveXhsResearchMcpUrl(config: MatrixConfig): string {
  const research =
    config.platforms?.xiaohongshu?.researchMcpUrl?.trim();
  if (research) return research;
  return resolveXhsMcpUrl(config);
}

export function resolveXhsPublishMcpUrl(config: MatrixConfig): string {
  const publish = config.platforms?.xiaohongshu?.publishMcpUrl?.trim();
  if (publish) return publish;
  return resolveXhsMcpUrl(config);
}

const DEFAULT_MP_DATA_API = "http://127.0.0.1:18011";

export function resolveMpDataConsoleApiUrl(config: MatrixConfig): string {
  const url = config.platforms?.wechat?.mpDataConsole?.apiBaseUrl?.trim();
  return url || DEFAULT_MP_DATA_API;
}

export function resolveMpDataConsoleUiUrl(config: MatrixConfig): string {
  const url = config.platforms?.wechat?.mpDataConsole?.uiBaseUrl?.trim();
  return url || "http://127.0.0.1:5173";
}

/** 融合安装目录：默认 vendor/mp-data-console（与 Matrix 同仓） */
export function resolveMpDataConsoleInstallDir(
  matrixRoot: string,
  config: MatrixConfig
): string {
  const raw = config.platforms?.wechat?.mpDataConsole?.installDir?.trim();
  if (raw) return path.resolve(raw);
  return path.join(path.resolve(matrixRoot), "vendor", "mp-data-console");
}

export function getMpDataConsoleResearchMode(
  config: MatrixConfig,
  matrixRoot?: string
) {
  const mp = config.platforms?.wechat?.mpDataConsole;
  const root = matrixRoot ? path.resolve(matrixRoot) : process.cwd();
  return {
    enabled: mp?.enabled !== false && config.platforms?.wechat?.enabled !== false,
    apiBaseUrl: resolveMpDataConsoleApiUrl(config),
    uiBaseUrl: resolveMpDataConsoleUiUrl(config),
    installDir: resolveMpDataConsoleInstallDir(root, config),
    autoStart: mp?.autoStart !== false,
    maxKeywordsPerRun: mp?.maxKeywordsPerRun ?? 4,
    maxArticlesPerKeyword: mp?.maxArticlesPerKeyword ?? 5,
    benchmarkMpNames: mp?.benchmarkMpNames ?? [],
  };
}

export function getXhsResearchMode(config: MatrixConfig) {
  const rm = config.platforms?.xiaohongshu?.researchMode;
  return {
    searchOnly: rm?.searchOnly !== false,
    delayBetweenSearchesMs: rm?.delayBetweenSearchesMs ?? 12_000,
    maxSearchesPerRun: rm?.maxSearchesPerRun ?? 3,
    batchPauseMs: rm?.batchPauseMs ?? 45_000,
    maxTotalKeywordSearches: rm?.maxTotalKeywordSearches ?? 12,
    logoutAfterResearch: rm?.logoutAfterResearch !== false,
  };
}

export interface ResearchRuntimeOptions {
  fastMode: boolean;
  searchOnly: boolean;
  delayBetweenSearchesMs: number;
  maxSearchesPerRun: number;
  batchPauseMs: number;
  maxTotalKeywordSearches: number;
  logoutAfterResearch: boolean;
  maxNotesPerKeyword: number;
  maxNoteDetailFetches: number;
  redbookTopicMaxKeywords: number;
  redbookTopicsEnabled: boolean;
}

/** 根据 fastMode 合并 config，快速模式显著缩短 MCP + LLM 时间 */
export function resolveResearchRuntimeOptions(
  config: MatrixConfig,
  fastMode?: boolean
): ResearchRuntimeOptions {
  const base = getXhsResearchMode(config);
  const fast = fastMode ?? config.research?.fastMode !== false;
  const notesPerKw = config.research?.maxNotesPerKeyword ?? 12;
  const detailFetches = config.research?.maxNoteDetailFetches ?? 4;
  const rb = config.research?.redbookTopics;
  const rbMax =
    rb?.maxKeywords && rb.maxKeywords > 0
      ? rb.maxKeywords
      : fast
        ? 2
        : 3;

  if (!fast) {
    return {
      fastMode: false,
      ...base,
      maxNotesPerKeyword: notesPerKw,
      maxNoteDetailFetches: detailFetches,
      redbookTopicMaxKeywords: rbMax,
      redbookTopicsEnabled: rb?.enabled !== false,
    };
  }

  return {
    fastMode: true,
    ...base,
    maxTotalKeywordSearches: Math.min(base.maxTotalKeywordSearches, 4),
    batchPauseMs: Math.min(base.batchPauseMs, 20_000),
    delayBetweenSearchesMs: Math.min(base.delayBetweenSearchesMs, 10_000),
    maxNotesPerKeyword: Math.min(notesPerKw, 5),
    maxNoteDetailFetches: 0,
    redbookTopicMaxKeywords: rbMax,
    redbookTopicsEnabled: rb?.enabled !== false,
  };
}
