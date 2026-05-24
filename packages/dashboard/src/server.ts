import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import {
  attachVideoToCampaign,
  loadConfig,
  loadCampaigns,
  listScreenArcRecordings,
  planBatchCampaigns,
  publishToWechatDraft,
  publishToXiaohongshu,
  resolveScreenArcConfig,
  runGenerateForCampaign,
  scanProject,
} from "@project-matrix/core";
import type { PlatformId } from "@project-matrix/core";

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
  res.json(config);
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
    const platforms = (req.body?.platforms ?? ["xiaohongshu", "wechat"]) as PlatformId[];
    const onlyIds = req.body?.sellingPointIds as string[] | undefined;

    const { sellingPoints } = await scanProject(projectRoot);
    const filtered = onlyIds?.length
      ? sellingPoints.filter((p) => onlyIds.includes(p.id))
      : sellingPoints.filter((p) => p.source === "readme-table");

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
    const files = await listOutputFiles(outputDir);
    res.json({ preview, xhs, wechat, files, outputDir });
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

    for (const content of record.contents) {
      if (content.platform === "xiaohongshu") {
        const r = await publishToXiaohongshu({
          mcpUrl: config.platforms.xiaohongshu.mcpUrl,
          content,
          campaignOutputDir: outputDir,
          confirmed,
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

app.listen(PORT, () => {
  console.log(`\n  Project Matrix 控制台\n  http://localhost:${PORT}\n  根目录: ${MATRIX_ROOT}\n`);
});
