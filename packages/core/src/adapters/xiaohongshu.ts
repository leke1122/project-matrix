import { readFile } from "node:fs/promises";
import path from "node:path";
import type { GeneratedContent } from "../types.js";

/**
 * Phase 1: delegate publish to xiaohongshu-mcp HTTP API (when running).
 * @see https://github.com/xpzouying/xiaohongshu-mcp
 */
export async function publishToXiaohongshu(input: {
  mcpUrl: string;
  content: GeneratedContent;
  campaignOutputDir: string;
  confirmed: boolean;
  /** 为 true 时拒绝 MCP 发布（调研小号仅搜索） */
  researchSearchOnly?: boolean;
}): Promise<{ ok: boolean; message: string }> {
  if (input.researchSearchOnly) {
    return {
      ok: false,
      message:
        "当前配置为「调研 MCP 仅搜索」。请复制草稿到小红书 App 手动发布，或为发布单独配置 publishMcpUrl。",
    };
  }
  if (!input.confirmed) {
    return { ok: false, message: "Semi-auto mode: set confirmed=true after human review." };
  }

  const mdPath = path.join(input.campaignOutputDir, "xiaohongshu.md");
  let title = input.content.title;
  let body = input.content.body;
  try {
    const md = await readFile(mdPath, "utf-8");
    const lines = md.split("\n");
    title = lines[0]?.replace(/^#\s*/, "") ?? title;
    body = lines.slice(2).join("\n").trim() || body;
  } catch {
    /* use content object */
  }

  const images = input.content.imagePaths.filter(Boolean);
  if (images.length === 0) {
    return {
      ok: false,
      message:
        "No images for XHS. Add screenshots to imagePaths or run matrix assets capture. " +
        `Draft ready: ${mdPath}`,
    };
  }

  try {
    const res = await fetch(`${input.mcpUrl.replace(/\/$/, "")}/api/publish`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, content: body, images }),
    });
    if (!res.ok) {
      const text = await res.text();
      return {
        ok: false,
        message: `xiaohongshu-mcp returned ${res.status}. Is MCP running? ${text.slice(0, 200)}`,
      };
    }
    return { ok: true, message: "Published via xiaohongshu-mcp (or queued)." };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      ok: false,
      message:
        `Cannot reach xiaohongshu-mcp at ${input.mcpUrl}. Start MCP first. Error: ${msg}. ` +
        `Draft: ${mdPath}`,
    };
  }
}
