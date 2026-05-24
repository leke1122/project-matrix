import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";
import {
  applyLlmProviderPreset,
  detectLlmProviderId,
  getLlmProviderPreset,
} from "./llm-providers.js";

const ConfigSchema = z.object({
  brand: z.object({
    name: z.string().default("数字化顾问"),
    author: z.string().default(""),
    tone: z.string().default("专业、案例导向"),
    audience: z.string().default("中小企业数字化负责人"),
  }),
  projectRoots: z.record(z.string()).default({}),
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
    })
    .default({}),
});

export type MatrixConfig = z.infer<typeof ConfigSchema>;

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
