#!/usr/bin/env node
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import {
  loadConfig,
  loadCampaigns,
  planBatchCampaigns,
  publishToWechatDraft,
  publishToXiaohongshu,
  runGenerateForCampaign,
  scanProject,
} from "@project-matrix/core";

const MATRIX_ROOT = path.resolve(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..");

function usage(): void {
  console.log(`
project-matrix CLI (v0.1)

  matrix scan --project <path>
  matrix plan --project <path> [--platforms xiaohongshu,wechat]
  matrix list --project <path>
  matrix generate --project <path> --campaign <id>
  matrix preview --project <path> --campaign <id>
  matrix publish --project <path> --campaign <id> --confirm

Examples:
  matrix scan --project E:\\WPS
  matrix plan --project E:\\WPS
  matrix generate --project E:\\WPS --campaign camp-sp-1-xxx
  matrix publish --project E:\\WPS --campaign camp-sp-1-xxx --confirm
`);
}

function parseArgs(argv: string[]): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = { _: argv[0] ?? "help" };
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        out[key] = true;
      } else {
        out[key] = next;
        i++;
      }
    }
  }
  return out;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const cmd = String(args._ ?? "help");
  const projectRoot = args.project
    ? path.resolve(String(args.project))
    : process.cwd();
  const config = await loadConfig(MATRIX_ROOT);

  if (cmd === "help" || cmd === "--help") {
    usage();
    return;
  }

  if (cmd === "scan") {
    const result = await scanProject(projectRoot);
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  if (cmd === "plan") {
    const { sellingPoints } = await scanProject(projectRoot);
    const platforms = String(args.platforms ?? "xiaohongshu,wechat")
      .split(",")
      .map((p) => p.trim()) as ("xiaohongshu" | "wechat")[];
    const planned = await planBatchCampaigns({
      projectRoot,
      sellingPoints,
      platforms,
    });
    console.log(`Planned ${planned.length} campaigns.`);
    for (const c of planned) {
      console.log(`  ${c.campaignId} → ${c.sellingPointId}`);
    }
    return;
  }

  if (cmd === "list") {
    console.log(JSON.stringify(await loadCampaigns(projectRoot), null, 2));
    return;
  }

  const campaignId = String(args.campaign ?? "");
  if (!campaignId && ["generate", "preview", "publish"].includes(cmd)) {
    console.error("Missing --campaign <id>");
    process.exit(1);
  }

  if (cmd === "generate") {
    const { previewPath } = await runGenerateForCampaign({
      matrixRoot: MATRIX_ROOT,
      projectRoot,
      campaignId,
      config,
    });
    console.log(`Generated. Preview: ${previewPath}`);
    return;
  }

  if (cmd === "preview") {
    const previewPath = path.resolve(
      MATRIX_ROOT,
      config.workflow.outputDir,
      campaignId,
      "PREVIEW.md"
    );
    console.log(await readFile(previewPath, "utf-8"));
    return;
  }

  if (cmd === "publish") {
    const confirmed = args.confirm === true || args.confirm === "true";
    const campaigns = await loadCampaigns(projectRoot);
    const record = campaigns.find((c) => c.campaignId === campaignId);
    if (!record) throw new Error("Campaign not found");

    const outputDir = path.resolve(
      MATRIX_ROOT,
      config.workflow.outputDir,
      campaignId
    );

    for (const content of record.contents) {
      if (content.platform === "xiaohongshu") {
        const r = await publishToXiaohongshu({
          mcpUrl: config.platforms.xiaohongshu.mcpUrl,
          content,
          campaignOutputDir: outputDir,
          confirmed,
        });
        console.log(r.message);
      }
      if (content.platform === "wechat") {
        const r = await publishToWechatDraft({
          appId: config.platforms.wechat.appId,
          appSecret: config.platforms.wechat.appSecret,
          author: config.platforms.wechat.author,
          content,
          campaignOutputDir: outputDir,
          confirmed,
        });
        console.log(r.message);
      }
    }
    return;
  }

  usage();
  process.exit(1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
