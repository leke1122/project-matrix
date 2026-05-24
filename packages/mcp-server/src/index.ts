#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import path from "node:path";
import {
  loadConfig,
  loadCampaigns,
  planBatchCampaigns,
  publishToWechatDraft,
  publishToXiaohongshu,
  runGenerateForCampaign,
  runViralResearch,
  scanProject,
} from "@project-matrix/core";

const MATRIX_ROOT = process.env.PROJECT_MATRIX_ROOT ?? process.cwd();

const server = new McpServer({
  name: "project-matrix",
  version: "0.1.0",
});

server.tool(
  "matrix_scan_project",
  "Scan a project directory (e.g. E:\\WPS) and extract selling points from README/package.json for content campaigns.",
  {
    projectRoot: z.string().describe("Absolute path to the project to promote"),
  },
  async ({ projectRoot }) => {
    const result = await scanProject(projectRoot);
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(result, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "matrix_plan_campaigns",
  "Create a batch queue: one campaign per selling point (e.g. 5 advantages → 5 posts).",
  {
    projectRoot: z.string(),
    platforms: z
      .array(z.enum(["xiaohongshu", "wechat", "douyin", "x"]))
      .default(["xiaohongshu", "wechat"]),
  },
  async ({ projectRoot, platforms }) => {
    const { sellingPoints } = await scanProject(projectRoot);
    const planned = await planBatchCampaigns({
      projectRoot,
      sellingPoints,
      platforms,
    });
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ count: planned.length, campaigns: planned }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "matrix_generate_campaign",
  "Generate platform-native draft copy (XHS + WeChat) for one campaign. Writes PREVIEW.md for human review.",
  {
    projectRoot: z.string(),
    campaignId: z.string(),
  },
  async ({ projectRoot, campaignId }) => {
    const config = await loadConfig(MATRIX_ROOT);
    const { previewPath, outputDir } = await runGenerateForCampaign({
      matrixRoot: MATRIX_ROOT,
      projectRoot,
      campaignId,
      config,
    });
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify({ previewPath, outputDir, status: "awaiting_confirm" }, null, 2),
        },
      ],
    };
  }
);

server.tool(
  "matrix_list_campaigns",
  "List planned/generated campaigns for a project.",
  { projectRoot: z.string() },
  async ({ projectRoot }) => {
    const campaigns = await loadCampaigns(projectRoot);
    return {
      content: [{ type: "text", text: JSON.stringify(campaigns, null, 2) }],
    };
  }
);

server.tool(
  "matrix_research_viral",
  "AI: extract platform keywords from project, search XHS via xiaohongshu-mcp (if running), analyze viral note structure. Saves report under project/.project-matrix/research/",
  {
    projectRoot: z.string(),
    maxKeywords: z.number().optional(),
  },
  async ({ projectRoot, maxKeywords }) => {
    const config = await loadConfig(MATRIX_ROOT);
    const result = await runViralResearch({
      projectRoot,
      matrixRoot: MATRIX_ROOT,
      config,
      maxKeywords,
    });
    return {
      content: [
        {
          type: "text",
          text: JSON.stringify(
            {
              markdownPath: result.markdownPath,
              reportPath: result.reportPath,
              keywords: result.report.keywords.map((k) => k.term),
              playbook: result.report.playbook,
            },
            null,
            2
          ),
        },
      ],
    };
  }
);

server.tool(
  "matrix_publish_campaign",
  "Semi-auto publish after review. Set confirmed=true only after user approves PREVIEW.md.",
  {
    projectRoot: z.string(),
    campaignId: z.string(),
    confirmed: z.boolean().default(false),
  },
  async ({ projectRoot, campaignId, confirmed }) => {
    const config = await loadConfig(MATRIX_ROOT);
    const campaigns = await loadCampaigns(projectRoot);
    const record = campaigns.find((c) => c.campaignId === campaignId);
    if (!record) {
      return { content: [{ type: "text", text: `Campaign not found: ${campaignId}` }] };
    }

    const outputDir = path.resolve(
      MATRIX_ROOT,
      config.workflow.outputDir,
      campaignId
    );
    const logs: string[] = [];

    for (const content of record.contents) {
      if (content.platform === "xiaohongshu" && config.platforms.xiaohongshu.enabled) {
        const r = await publishToXiaohongshu({
          mcpUrl: config.platforms.xiaohongshu.mcpUrl,
          content,
          campaignOutputDir: outputDir,
          confirmed,
        });
        logs.push(`[xhs] ${r.message}`);
      }
      if (content.platform === "wechat" && config.platforms.wechat.enabled) {
        const r = await publishToWechatDraft({
          appId: config.platforms.wechat.appId,
          appSecret: config.platforms.wechat.appSecret,
          author: config.platforms.wechat.author || config.brand.author,
          content,
          campaignOutputDir: outputDir,
          confirmed,
        });
        logs.push(`[wechat] ${r.message}`);
      }
    }

    return {
      content: [{ type: "text", text: logs.join("\n") }],
    };
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
