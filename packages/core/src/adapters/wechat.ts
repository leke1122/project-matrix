import { readFile } from "node:fs/promises";
import path from "node:path";
import type { GeneratedContent } from "../types.js";

async function getAccessToken(appId: string, appSecret: string): Promise<string> {
  const url = `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${appId}&secret=${appSecret}`;
  const res = await fetch(url);
  const data = (await res.json()) as { access_token?: string; errcode?: number; errmsg?: string };
  if (!data.access_token) {
    throw new Error(`WeChat token error: ${data.errmsg ?? JSON.stringify(data)}`);
  }
  return data.access_token;
}

/**
 * Create WeChat Official Account draft (semi-auto: user publishes from backend).
 */
export async function publishToWechatDraft(input: {
  appId: string;
  appSecret: string;
  author: string;
  content: GeneratedContent;
  campaignOutputDir: string;
  thumbMediaId?: string;
  confirmed: boolean;
}): Promise<{ ok: boolean; message: string }> {
  if (!input.confirmed) {
    return { ok: false, message: "Semi-auto mode: set confirmed=true after human review." };
  }
  if (!input.appId || !input.appSecret) {
    return {
      ok: false,
      message: "Configure platforms.wechat.appId/appSecret in project-matrix.config.json",
    };
  }

  const mdPath = path.join(input.campaignOutputDir, "wechat.md");
  let title = input.content.title;
  let body = input.content.body;
  try {
    const md = await readFile(mdPath, "utf-8");
    const lines = md.split("\n");
    title = lines[0]?.replace(/^#\s*/, "") ?? title;
    body = lines.slice(2).join("\n").trim() || body;
  } catch {
    /* fallback */
  }

  const htmlBody = body
    .split("\n")
    .map((line) => {
      if (line.startsWith("## ")) return `<h2>${line.slice(3)}</h2>`;
      if (line.startsWith("> ")) return `<blockquote>${line.slice(2)}</blockquote>`;
      if (line.startsWith("- ")) return `<p>• ${line.slice(2)}</p>`;
      return `<p>${line}</p>`;
    })
    .join("\n");

  try {
    const token = await getAccessToken(input.appId, input.appSecret);
    const draftRes = await fetch(
      `https://api.weixin.qq.com/cgi-bin/draft/add?access_token=${token}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          articles: [
            {
              title: title.slice(0, 32),
              author: input.author.slice(0, 16) || "project-matrix",
              digest: body.replace(/[#>*\-]/g, "").slice(0, 120),
              content: htmlBody.slice(0, 18000),
              content_source_url: "",
              thumb_media_id: input.thumbMediaId ?? "",
              need_open_comment: 0,
              only_fans_can_comment: 0,
            },
          ],
        }),
      }
    );
    const data = (await draftRes.json()) as { media_id?: string; errcode?: number; errmsg?: string };
    if (data.errcode && data.errcode !== 0) {
      return { ok: false, message: `WeChat draft error: ${data.errmsg}` };
    }
    return {
      ok: true,
      message: `Draft created. media_id=${data.media_id}. Open 公众号后台 → 草稿箱 审核发布。`,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, message: msg };
  }
}
