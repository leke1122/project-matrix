import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { exec, spawn } from "node:child_process";
import {
  attachVideoToCampaign,
  loadConfig,
  saveLlmSettings,
  resolvePlanPlatforms,
  resolveXhsResearchMcpUrl,
  resolveXhsPublishMcpUrl,
  getXhsResearchMode,
  loadCampaigns,
  listScreenArcRecordings,
  planBatchCampaigns,
  deleteCampaign,
  publishToWechatDraft,
  publishToXiaohongshu,
  resolveScreenArcConfig,
  runGenerateForCampaign,
  runViralResearch,
  resolveLlmConfig,
  scanProject,
  LLM_PROVIDER_PRESETS,
  detectLlmProviderId,
  runLlmSelfTest,
  resolveSelfTestLlmInput,
  preflightLlmFromConfig,
  getXhsMcpStatus,
  fetchXhsLoginQrcode,
  clearXhsMcpCookies,
  getMpDataConsoleStatus,
  probeWebSearch,
  resolveMpDataConsoleApiUrl,
  getMpDataConsoleResearchMode,
} from "@project-matrix/core";
import type { PlatformId } from "@project-matrix/core";
import { pickWindowsFolder } from "./pick-folder.js";
import {
  getManagedXhsMcpPid,
  launchXhsLoginWindow,
  resolveXhsMcpInstallPaths,
  startXhsMcpService,
} from "./xhs-mcp-process.js";
import {
  getManagedMpConsolePids,
  resolveMpConsolePaths,
  runMpConsoleSetup,
  startMpDataConsoleStack,
} from "./mp-console-process.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const MATRIX_ROOT = process.env.PROJECT_MATRIX_ROOT ?? path.resolve(__dirname, "..", "..", "..");
const PORT = Number(process.env.MATRIX_UI_PORT ?? 3920);
const PUBLIC_DIR = path.join(__dirname, "..", "public");

const app = express();
app.use(express.json({ limit: "2mb" }));

app.use("/api/output", express.static(path.join(MATRIX_ROOT, ".project-matrix", "output")));

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, matrixRoot: MATRIX_ROOT });
});

app.get("/api/config", async (_req, res) => {
  const config = await loadConfig(MATRIX_ROOT);
  const llm = resolveLlmConfig(config);
  const provider =
    config.llm.provider?.trim() ||
    detectLlmProviderId(config.llm.baseUrl ?? "");
  res.json({
    ...config,
    llm: {
      ...config.llm,
      apiKey: llm.apiKey ? "***" : "",
      provider,
    },
    llmProviders: LLM_PROVIDER_PRESETS.map((p) => ({
      id: p.id,
      name: p.name,
      baseUrl: p.baseUrl,
      defaultModel: p.defaultModel,
      models: p.models,
      keyPlaceholder: p.keyPlaceholder,
    })),
    llmReady: llm.enabled,
  });
});

app.post("/api/settings/llm", async (req, res) => {
  try {
    const apiKey = String(req.body?.apiKey ?? "");
    const baseUrl = String(req.body?.baseUrl ?? "");
    const model = String(req.body?.model ?? "");
    const provider = String(req.body?.provider ?? "");
    await saveLlmSettings(MATRIX_ROOT, { apiKey, baseUrl, model, provider });
    const config = await loadConfig(MATRIX_ROOT);
    const llm = resolveLlmConfig(config);
    res.json({
      ok: true,
      llmReady: llm.enabled,
      savedTo: path.join(MATRIX_ROOT, "project-matrix.config.json"),
      llm: {
        provider:
          config.llm.provider?.trim() ||
          detectLlmProviderId(config.llm.baseUrl ?? ""),
        baseUrl: config.llm.baseUrl,
        model: config.llm.model,
        apiKey: llm.apiKey ? "***" : "",
      },
    });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.post("/api/settings/llm/test", async (req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const saved = resolveLlmConfig(config);
    let apiKey = String(req.body?.apiKey ?? "").trim();
    if (!apiKey || apiKey === "***") {
      apiKey = saved.apiKey;
    }
    if (!apiKey) {
      res.status(400).json({
        error: "请先填写 API Key，或先保存配置后再自检（可留空 Key 使用已保存的）",
      });
      return;
    }

    const provider = String(req.body?.provider ?? config.llm.provider ?? "");
    const baseUrl = String(req.body?.baseUrl ?? "");
    const model = String(req.body?.model ?? "");

    const llmInput = resolveSelfTestLlmInput({
      apiKey,
      provider,
      baseUrl,
      model,
      fallbackBaseUrl: saved.baseUrl,
      fallbackModel: saved.model,
    });

    const result = await runLlmSelfTest(llmInput);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

function parseRequestBool(v: unknown): boolean {
  return v === true || v === "true" || v === 1 || v === "1";
}

app.get("/api/xhs-mcp/status", async (_req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const mcpUrl = resolveXhsResearchMcpUrl(config);
    const status = await getXhsMcpStatus(mcpUrl);
    const paths = resolveXhsMcpInstallPaths(config);
    const mode = getXhsResearchMode(config);
    res.json({
      ...status,
      installDir: paths.installDir,
      exePath: paths.exePath,
      exeExists: existsSync(paths.exePath),
      researchLimits: {
        maxSearchesPerRun: mode.maxSearchesPerRun,
        delayBetweenSearchesMs: mode.delayBetweenSearchesMs,
        batchPauseMs: mode.batchPauseMs,
        maxTotalKeywordSearches: mode.maxTotalKeywordSearches,
      },
    });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.post("/api/xhs-mcp/qrcode", async (_req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const mcpUrl = resolveXhsResearchMcpUrl(config);
    const result = await fetchXhsLoginQrcode(mcpUrl);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

/** 打开 xiaohongshu-login 图形窗口扫码（API 二维码被 Defender 拦截时使用） */
app.post("/api/xhs-mcp/login-window", async (_req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const result = launchXhsLoginWindow(config);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.post("/api/xhs-mcp/clear-cookies", async (_req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const mcpUrl = resolveXhsResearchMcpUrl(config);
    const result = await clearXhsMcpCookies(mcpUrl);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

/** 启动本机 xiaohongshu-mcp 进程（调研小号） */
app.post("/api/xhs-mcp/start", async (_req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const mcpUrl = resolveXhsResearchMcpUrl(config);
    const paths = resolveXhsMcpInstallPaths(config);
    const started = await startXhsMcpService(config);
    const status = started.online
      ? await getXhsMcpStatus(mcpUrl)
      : await getXhsMcpStatus(mcpUrl).catch(() => null);

    // 启动时不自动拉二维码，避免连续请求触发小红书「Requests too frequent」
    const qrcode = undefined;

    const mode = getXhsResearchMode(config);
    res.json({
      ...started,
      status,
      qrcode,
      managedPid: getManagedXhsMcpPid(),
      installDir: paths.installDir,
      exePath: paths.exePath,
      researchLimits: {
        maxSearchesPerRun: mode.maxSearchesPerRun,
        delayBetweenSearchesMs: mode.delayBetweenSearchesMs,
        batchPauseMs: mode.batchPauseMs,
        maxTotalKeywordSearches: mode.maxTotalKeywordSearches,
      },
    });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.get("/api/research/latest", async (req, res) => {
  try {
    const projectRoot = path.resolve(String(req.query.projectRoot ?? ""));
    if (!projectRoot) {
      res.status(400).json({ error: "projectRoot required" });
      return;
    }
    const dir = path.join(projectRoot, ".project-matrix", "research");
    if (!existsSync(dir)) {
      res.json({ found: false });
      return;
    }
    const files = (await readdir(dir)).filter((f) => /^viral-.*\.md$/i.test(f));
    if (!files.length) {
      res.json({ found: false });
      return;
    }
    let latestFile = files[0];
    let latestTime = 0;
    for (const f of files) {
      const st = await stat(path.join(dir, f));
      const t = st.mtimeMs;
      if (t > latestTime) {
        latestTime = t;
        latestFile = f;
      }
    }
    const markdownPath = path.join(dir, latestFile);
    const markdown = await readFile(markdownPath, "utf-8");
    const jsonPath = markdownPath.replace(/\.md$/i, ".json");
    let meta: Record<string, unknown> = {};
    if (existsSync(jsonPath)) {
      meta = JSON.parse(await readFile(jsonPath, "utf-8")) as Record<string, unknown>;
    }
    res.json({
      found: true,
      fromCache: true,
      projectRoot,
      projectName: meta.projectName,
      generatedAt: meta.generatedAt,
      xhsMcpRequested: meta.xhsMcpRequested,
      xhsMcpEnabled: meta.xhsMcpEnabled,
      markdownPath,
      markdown,
    });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

/** 调研前自检：使用已保存的 API 配置（轻量对话 + 可选余额） */
app.post("/api/llm/preflight", async (_req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const result = await preflightLlmFromConfig(config);
    res.json(result);
  } catch (e) {
    res.status(500).json({
      ok: false,
      summary: messageOf(e),
      connection: { ok: false, latencyMs: 0, error: messageOf(e) },
      balance: { status: "error", message: "未检测" },
    });
  }
});

app.post("/api/research/viral", async (req, res) => {
  const RESEARCH_HTTP_TIMEOUT_MS = 65 * 60_000;
  req.setTimeout(RESEARCH_HTTP_TIMEOUT_MS);
  res.setTimeout(RESEARCH_HTTP_TIMEOUT_MS);
  try {
    const mode = req.body?.mode === "expert" ? "expert" : "project";
    const scenarioTopic = String(req.body?.scenarioTopic ?? "").trim();
    let projectRoot = String(req.body?.projectRoot ?? "").trim();
    if (mode === "expert") {
      if (!scenarioTopic) {
        res.status(400).json({ error: "专家模式请填写行业/场景，如：中小型模具企业生产管理" });
        return;
      }
      if (!projectRoot) projectRoot = MATRIX_ROOT;
    } else if (!projectRoot) {
      res.status(400).json({ error: "projectRoot required" });
      return;
    }
    const config = await loadConfig(MATRIX_ROOT);
    const useXhsMcp = parseRequestBool(req.body?.useXhsMcp);
    const useMpDataConsole =
      req.body?.useMpDataConsole === undefined
        ? mode === "expert"
          ? config.expert?.defaultResearchSources?.wechatMp !== false
          : getMpDataConsoleResearchMode(config).enabled
        : parseRequestBool(req.body?.useMpDataConsole);
    const useWebSearch =
      req.body?.useWebSearch === undefined
        ? mode === "expert"
          ? config.expert?.defaultResearchSources?.web !== false
          : false
        : parseRequestBool(req.body?.useWebSearch);
    const researchSources =
      req.body?.researchSources && typeof req.body.researchSources === "object"
        ? {
            xiaohongshu: parseRequestBool(req.body.researchSources.xiaohongshu),
            wechatMp: parseRequestBool(req.body.researchSources.wechatMp),
            web: parseRequestBool(req.body.researchSources.web),
            toolKnowledgeBase: parseRequestBool(req.body.researchSources.toolKnowledgeBase),
          }
        : undefined;
    const fastRaw = req.body?.fastMode;
    const fastMode =
      fastRaw === false || fastRaw === "false"
        ? false
        : fastRaw === true || fastRaw === "true"
          ? true
          : config.research?.fastMode !== false;
    const result = await runViralResearch({
      projectRoot,
      matrixRoot: MATRIX_ROOT,
      config,
      maxKeywords: Number(req.body?.maxKeywords) || config.research?.maxKeywords,
      useXhsMcp,
      useMpDataConsole,
      useWebSearch,
      researchSources,
      fastMode,
      mode,
      scenarioTopic: mode === "expert" ? scenarioTopic : undefined,
      manualSampleUrls: Array.isArray(req.body?.manualSampleUrls)
        ? (req.body.manualSampleUrls as string[])
        : undefined,
    });
    const markdown = await readFile(result.markdownPath, "utf-8");
    res.json({
      projectRoot: result.report.projectRoot,
      projectName: result.report.projectName,
      markdownPath: result.markdownPath,
      reportPath: result.reportPath,
      industryReportPath: result.industryReportPath,
      mediaPackPath: result.mediaPackPath,
      markdown,
      keywords: result.report.keywords,
      playbook: result.report.playbook,
      xhsMcpRequested: result.report.xhsMcpRequested,
      xhsMcpEnabled: result.report.xhsMcpEnabled,
      mpDataConsoleRequested: result.report.mpDataConsoleRequested,
      mpDataConsoleEnabled: result.report.mpDataConsoleEnabled,
      webSearchRequested: result.report.webSearchRequested,
      researchSourcesUsed: result.report.researchSourcesUsed,
      generatedAt: result.report.generatedAt,
      topicValidation: result.report.topicValidation,
      sampleSourceSummary: result.report.sampleSourceSummary,
      manualSampleCount: result.report.manualSampleCount,
      researchMode: result.report.researchMode,
      scenarioTopic: result.report.scenarioTopic,
      expertSolution: result.report.expertSolution,
      industryReport: result.report.industryReport,
      mediaPack: result.report.mediaPack,
      toolEvaluation: result.report.toolEvaluation,
    });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

/** 本机弹出文件夹选择框（Windows） */
app.post("/api/pick-folder", async (req, res) => {
  try {
    if (process.platform !== "win32") {
      res.status(501).json({
        error: "文件夹选择对话框目前仅支持 Windows。请手动输入路径。",
      });
      return;
    }
    const initialDir = String(req.body?.initialDir ?? "").trim();
    const { path: picked, error: pickError } = await pickWindowsFolder(
      initialDir && existsSync(initialDir) ? initialDir : undefined
    );
    if (pickError) {
      res.status(500).json({
        error: pickError,
        hint: "也可直接在输入框粘贴路径，例如 E:\\WPS",
      });
      return;
    }
    if (!picked) {
      res.json({
        canceled: true,
        path: null,
        hint: "未选择文件夹。请查看是否弹出选择窗口（可能在任务栏），或手动输入路径。",
      });
      return;
    }
    if (!existsSync(picked)) {
      res.status(400).json({ error: "所选路径不存在" });
      return;
    }
    res.json({ canceled: false, path: picked });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

/** 配置中的常用项目路径 */
app.get("/api/project-presets", async (_req, res) => {
  const config = await loadConfig(MATRIX_ROOT);
  const presets = Object.entries(config.projectRoots).map(([key, path]) => ({
    key,
    path,
  }));
  res.json({ presets });
});

app.get("/api/mp-data-console/status", async (_req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const apiUrl = resolveMpDataConsoleApiUrl(config);
    const mode = getMpDataConsoleResearchMode(config, MATRIX_ROOT);
    const paths = resolveMpConsolePaths(config, MATRIX_ROOT);
    const status = await getMpDataConsoleStatus(apiUrl);
    res.json({
      ...status,
      enabled: mode.enabled,
      installDir: mode.installDir,
      uiBaseUrl: mode.uiBaseUrl,
      bundled: paths.installDir.includes(`${path.sep}vendor${path.sep}mp-data-console`),
      installed: paths.hasRequirements,
      venvReady: paths.hasVenv,
      managedPids: getManagedMpConsolePids(),
      benchmarkMpNames: mode.benchmarkMpNames,
      limits: {
        maxKeywordsPerRun: mode.maxKeywordsPerRun,
        maxArticlesPerKeyword: mode.maxArticlesPerKeyword,
      },
    });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.get("/api/research/web-search/status", async (_req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const probe = await probeWebSearch(config);
    const cfg = config.research?.webSearch;
    res.json({
      ...probe,
      enabled: cfg?.enabled !== false,
      provider: cfg?.provider ?? "auto",
      hasSerperKey: !!(cfg?.apiKey?.trim()),
    });
  } catch (e) {
    res.status(500).json({
      available: false,
      provider: "unknown",
      message: messageOf(e),
    });
  }
});

app.post("/api/mp-data-console/setup", async (_req, res) => {
  try {
    const result = runMpConsoleSetup(MATRIX_ROOT);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.post("/api/mp-data-console/start", async (_req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const result = await startMpDataConsoleStack(config, MATRIX_ROOT);
    const status = await getMpDataConsoleStatus(resolveMpDataConsoleApiUrl(config));
    res.json({ ...result, status, managedPids: getManagedMpConsolePids() });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.post("/api/scan", async (req, res) => {
  try {
    const projectRoot = String(req.body?.projectRoot ?? "");
    if (!projectRoot) {
      res.status(400).json({ error: "projectRoot required" });
      return;
    }
    const result = await scanProject(projectRoot);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.post("/api/plan", async (req, res) => {
  try {
    const projectRoot = String(req.body?.projectRoot ?? "");
    const config = await loadConfig(MATRIX_ROOT);
    const includeEnglish = req.body?.includeEnglish === true;
    const platforms = (req.body?.platforms ??
      resolvePlanPlatforms(config, includeEnglish)) as PlatformId[];
    const onlyIds = req.body?.sellingPointIds as string[] | undefined;

    const { sellingPoints } = await scanProject(projectRoot);
    const filtered = onlyIds?.length
      ? sellingPoints.filter((p) => onlyIds.includes(p.id))
      : sellingPoints;

    const planned = await planBatchCampaigns({
      projectRoot,
      sellingPoints: filtered,
      platforms,
    });
    res.json({ count: planned.length, campaigns: planned });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.get("/api/campaigns", async (req, res) => {
  try {
    const projectRoot = String(req.query.projectRoot ?? "");
    const campaigns = await loadCampaigns(projectRoot);
    const { sellingPoints } = await scanProject(projectRoot);
    const spMap = new Map(sellingPoints.map((p) => [p.id, p]));

    const enriched = campaigns.map((c) => ({
      ...c,
      sellingPointTitle: spMap.get(c.sellingPointId)?.title ?? c.sellingPointId,
      sellingPointSummary: spMap.get(c.sellingPointId)?.summary ?? "",
    }));
    res.json(enriched);
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.post("/api/campaigns/delete", async (req, res) => {
  try {
    const projectRoot = String(req.body?.projectRoot ?? "");
    const campaignId = String(req.body?.campaignId ?? "");
    if (!projectRoot || !campaignId) {
      res.status(400).json({ error: "projectRoot and campaignId required" });
      return;
    }
    const config = await loadConfig(MATRIX_ROOT);
    const result = await deleteCampaign({
      projectRoot,
      campaignId,
      matrixRoot: MATRIX_ROOT,
      outputDirRel: config.workflow.outputDir,
      removeOutput: req.body?.removeOutput !== false,
    });
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.post("/api/generate", async (req, res) => {
  try {
    const projectRoot = String(req.body?.projectRoot ?? "");
    const campaignId = String(req.body?.campaignId ?? "");
    const config = await loadConfig(MATRIX_ROOT);
    const { previewPath, outputDir } = await runGenerateForCampaign({
      matrixRoot: MATRIX_ROOT,
      projectRoot,
      campaignId,
      config,
    });
    const preview = await readFile(previewPath, "utf-8");
    const files = await listOutputFiles(outputDir);
    res.json({ previewPath, outputDir, preview, files });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.get("/api/preview", async (req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const campaignId = String(req.query.campaignId ?? "");
    const outputDir = path.join(MATRIX_ROOT, config.workflow.outputDir, campaignId);
    const previewPath = path.join(outputDir, "PREVIEW.md");
    if (!existsSync(previewPath)) {
      res.status(404).json({ error: "Preview not found. Generate first." });
      return;
    }
    const preview = await readFile(previewPath, "utf-8");
    const xhs = existsSync(path.join(outputDir, "xiaohongshu.md"))
      ? await readFile(path.join(outputDir, "xiaohongshu.md"), "utf-8")
      : null;
    const wechat = existsSync(path.join(outputDir, "wechat.md"))
      ? await readFile(path.join(outputDir, "wechat.md"), "utf-8")
      : null;
    const toutiao = existsSync(path.join(outputDir, "toutiao.md"))
      ? await readFile(path.join(outputDir, "toutiao.md"), "utf-8")
      : null;
    const xPost = existsSync(path.join(outputDir, "x.md"))
      ? await readFile(path.join(outputDir, "x.md"), "utf-8")
      : null;
    const linkedin = existsSync(path.join(outputDir, "linkedin.md"))
      ? await readFile(path.join(outputDir, "linkedin.md"), "utf-8")
      : null;
    const screenshots = existsSync(path.join(outputDir, "screenshots.md"))
      ? await readFile(path.join(outputDir, "screenshots.md"), "utf-8")
      : null;
    const files = await listOutputFiles(outputDir);
    res.json({ preview, xhs, wechat, toutiao, x: xPost, linkedin, screenshots, files, outputDir });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.post("/api/publish", async (req, res) => {
  try {
    const projectRoot = String(req.body?.projectRoot ?? "");
    const campaignId = String(req.body?.campaignId ?? "");
    const confirmed = Boolean(req.body?.confirmed);
    const config = await loadConfig(MATRIX_ROOT);
    const campaigns = await loadCampaigns(projectRoot);
    const record = campaigns.find((c) => c.campaignId === campaignId);
    if (!record) {
      res.status(404).json({ error: "Campaign not found" });
      return;
    }

    const outputDir = path.join(MATRIX_ROOT, config.workflow.outputDir, campaignId);
    const logs: { platform: string; ok: boolean; message: string }[] = [];

    const xhsMode = getXhsResearchMode(config);
    const publishMcpUrl = resolveXhsPublishMcpUrl(config);
    const blockMcpPublish =
      xhsMode.searchOnly && !config.platforms?.xiaohongshu?.publishMcpUrl?.trim();

    for (const content of record.contents) {
      if (content.platform === "xiaohongshu") {
        const r = await publishToXiaohongshu({
          mcpUrl: publishMcpUrl,
          content,
          campaignOutputDir: outputDir,
          confirmed,
          researchSearchOnly: blockMcpPublish,
        });
        logs.push({ platform: "xiaohongshu", ...r });
      }
      if (content.platform === "wechat") {
        const r = await publishToWechatDraft({
          appId: config.platforms.wechat.appId,
          appSecret: config.platforms.wechat.appSecret,
          author: config.platforms.wechat.author || config.brand.author,
          content,
          campaignOutputDir: outputDir,
          confirmed,
        });
        logs.push({ platform: "wechat", ...r });
      }
    }

    res.json({ logs });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.get("/api/screenarc/status", async (_req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const sa = resolveScreenArcConfig(config.screenarc);
    const recordings = sa.enabled
      ? await listScreenArcRecordings(sa.recordingsDir)
      : [];
    res.json({
      ...sa,
      recordingsCount: recordings.length,
      latest: recordings[0] ?? null,
    });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.get("/api/screenarc/recordings", async (_req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const sa = resolveScreenArcConfig(config.screenarc);
    res.json(await listScreenArcRecordings(sa.recordingsDir));
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.post("/api/screenarc/launch", async (_req, res) => {
  try {
    const config = await loadConfig(MATRIX_ROOT);
    const sa = resolveScreenArcConfig(config.screenarc);
    if (!sa.appPath || !existsSync(sa.appPath)) {
      res.status(400).json({
        error:
          "请先在 project-matrix.config.json 配置 screenarc.appPath（ScreenArc.exe 安装路径）",
      });
      return;
    }
    spawn(sa.appPath, [], { detached: true, stdio: "ignore" }).unref();
    res.json({ ok: true, message: "已尝试启动 ScreenArc" });
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.get("/api/screenarc/recording-script", async (req, res) => {
  try {
    const projectRoot = String(req.query.projectRoot ?? "");
    const campaignId = String(req.query.campaignId ?? "");
    const config = await loadConfig(MATRIX_ROOT);
    const { meta, sellingPoints } = await scanProject(projectRoot);
    const campaigns = await loadCampaigns(projectRoot);
    const camp = campaigns.find((c) => c.campaignId === campaignId);
    const sp = sellingPoints.find((p) => p.id === camp?.sellingPointId);

    const urls = config.assets.screenshotUrls.length
      ? config.assets.screenshotUrls
      : ["http://localhost:5173"];

    const lines = [
      `# ScreenArc 录制脚本 · ${sp?.title ?? "项目演示"}`,
      ``,
      `项目: ${meta.name}`,
      `卖点: ${sp?.summary ?? meta.description}`,
      ``,
      `## 建议步骤（约 60–90 秒）`,
      `1. 打开浏览器: ${urls[0]}`,
      ...(sp?.title === "登录"
        ? ["2. 演示登录（演示账号见项目 README）", "3. 展示指派订单列表"]
        : sp?.title === "SKU"
          ? ["2. 进入订单 → 材料/工费/局装 SKU 多选", "3. 改数量看合计变化"]
          : sp?.title === "导出"
            ? ["2. 完成报价保存", "3. 导出 PDF 或 PNG"]
            : ["2. 围绕「" + (sp?.title ?? "核心功能") + "」操作一遍", "3. 停顿 1 秒便于自动 zoom"]),
      ``,
      `## ScreenArc 设置建议`,
      `- 比例: 9:16（抖音/小红书）或 16:9（B站）`,
      `- 开启: 鼠标点击缩放、光标高亮`,
      `- 导出 MP4 后，在控制台「视频」页挂到本 campaign`,
      ``,
      `录屏目录: ${resolveScreenArcConfig(config.screenarc).recordingsDir}`,
    ];
    res.type("text/plain; charset=utf-8").send(lines.join("\n"));
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.post("/api/screenarc/attach", async (req, res) => {
  try {
    const projectRoot = String(req.body?.projectRoot ?? "");
    const campaignId = String(req.body?.campaignId ?? "");
    const videoPath = String(req.body?.videoPath ?? "");
    if (!videoPath || !existsSync(videoPath)) {
      res.status(400).json({ error: "videoPath 无效或文件不存在" });
      return;
    }
    const config = await loadConfig(MATRIX_ROOT);
    const result = await attachVideoToCampaign({
      sourceVideoPath: videoPath,
      matrixRoot: MATRIX_ROOT,
      outputDirRel: config.workflow.outputDir,
      campaignId,
      label: "demo",
    });
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: messageOf(e) });
  }
});

app.use(express.static(PUBLIC_DIR));

app.get("*", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

async function listOutputFiles(outputDir: string): Promise<string[]> {
  if (!existsSync(outputDir)) return [];
  const names = await readdir(outputDir);
  return names.filter((n) => /\.(png|jpg|jpeg|webp|gif)$/i.test(n));
}

function messageOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

const server = app.listen(PORT, () => {
  const url = `http://127.0.0.1:${PORT}`;
  console.log(`\n  Project Matrix 控制台\n  ${url}\n  根目录: ${MATRIX_ROOT}\n`);
  if (process.platform === "win32" && process.env.MATRIX_OPEN_BROWSER !== "0") {
    exec(`cmd /c start "" "${url}"`);
  }
  void (async () => {
    try {
      const config = await loadConfig(MATRIX_ROOT);
      const mode = getMpDataConsoleResearchMode(config, MATRIX_ROOT);
      if (mode.enabled && mode.autoStart) {
        const r = await startMpDataConsoleStack(config, MATRIX_ROOT);
        if (r.ok) {
          console.log("  公众号库（mp-data-console）已随 Matrix 启动");
        } else if (!r.backend.alreadyRunning) {
          console.log(
            `  公众号库未就绪：${r.backend.message}（可在控制台「公众号库」页安装/启动）`
          );
        }
      }
    } catch (e) {
      console.log("  公众号库自动启动跳过:", messageOf(e));
    }
  })();
});

server.on("error", (err: NodeJS.ErrnoException) => {
  if (err.code === "EADDRINUSE") {
    console.error(
      `\n[错误] 端口 ${PORT} 已被占用。\n` +
        `  请关闭旧控制台窗口，或运行 stop-dashboard.bat，或设置环境变量 MATRIX_UI_PORT=3921 后重试。\n`
    );
  } else {
    console.error("\n[错误] 服务启动失败:", err.message);
  }
  process.exit(1);
});
