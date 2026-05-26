import { fetchWithTimeout } from "../fetch-timeout.js";
import {
  enrichXhsNoteDetail,
  type XhsSearchNote,
} from "./xhs-search.js";
import { buildXhsNoteUrl, parseXhsNoteType } from "./xhs-note-meta.js";
import {
  getMpArticleByUrl,
  mpArticleToResearchNote,
} from "./mp-data-console.js";

export type ManualSamplePlatform =
  | "xiaohongshu"
  | "wechat"
  | "toutiao"
  | "x"
  | "linkedin"
  | "unknown";

export function parseManualSampleUrl(raw: string): {
  platform: ManualSamplePlatform;
  url: string;
  noteId?: string;
} {
  const url = raw.trim();
  if (!url || !/^https?:\/\//i.test(url)) {
    return { platform: "unknown", url };
  }

  if (/xiaohongshu\.com|xhslink\.com/i.test(url)) {
    const idMatch =
      url.match(/\/explore\/([a-zA-Z0-9]+)/) ||
      url.match(/\/discovery\/item\/([a-zA-Z0-9]+)/) ||
      url.match(/noteId=([a-zA-Z0-9]+)/);
    return {
      platform: "xiaohongshu",
      url,
      noteId: idMatch?.[1],
    };
  }

  if (/mp\.weixin\.qq\.com/i.test(url)) {
    return { platform: "wechat", url };
  }

  if (/toutiao\.com|toutiaocdn\.com|snssdk\.com/i.test(url)) {
    return { platform: "toutiao", url };
  }

  if (/^(https?:\/\/)?(www\.)?(x\.com|twitter\.com)\//i.test(url)) {
    return { platform: "x", url };
  }

  if (/linkedin\.com\/(posts|feed\/update|pulse|in\/[^/]+\/activity)/i.test(url)) {
    return { platform: "linkedin", url };
  }

  return { platform: "unknown", url };
}

function stripHtml(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function pickMeta(html: string, prop: string): string {
  const re = new RegExp(
    `<meta[^>]+(?:property|name)=["']${prop}["'][^>]+content=["']([^"']+)["']`,
    "i"
  );
  const m = html.match(re);
  if (m?.[1]) return m[1].trim();
  const re2 = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:property|name)=["']${prop}["']`,
    "i"
  );
  return re2.exec(html)?.[1]?.trim() ?? "";
}

async function fetchHtml(url: string, timeoutMs = 15_000): Promise<string> {
  const res = await fetchWithTimeout(
    url,
    {
      method: "GET",
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        Accept: "text/html",
      },
    },
    timeoutMs
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.text();
}

async function fetchWechatArticle(url: string): Promise<XhsSearchNote> {
  const html = await fetchHtml(url);
  let title =
    pickMeta(html, "og:title") ||
    html.match(/var\s+msg_title\s*=\s*["']([^"']+)["']/i)?.[1] ||
    html.match(/<h1[^>]*class="[^"]*rich_media_title[^"]*"[^>]*>([\s\S]*?)<\/h1>/i)?.[1]?.replace(/<[^>]+>/g, "") ||
    "微信公众号文章";
  title = title.trim();

  let desc =
    pickMeta(html, "og:description") ||
    html.match(/var\s+msg_desc\s*=\s*["']([^"']+)["']/i)?.[1] ||
    "";
  if (!desc) {
    const contentMatch = html.match(
      /id="js_content"[^>]*>([\s\S]*?)<\/div>/i
    );
    desc = contentMatch ? stripHtml(contentMatch[1]).slice(0, 1200) : "";
  }

  return {
    title: title.slice(0, 120),
    desc: desc.slice(0, 2000) || "（未能提取正文，请在浏览器打开链接后复制关键段落到分析）",
    likes: 0,
    collects: 0,
    comments: 0,
    url,
    noteType: "image",
    author: "微信公众号",
  };
}

async function fetchOgSocialPost(
  url: string,
  authorLabel: string
): Promise<XhsSearchNote> {
  const html = await fetchHtml(url);
  const title =
    pickMeta(html, "og:title") ||
    pickMeta(html, "twitter:title") ||
    html.match(/<title>([^<]+)<\/title>/i)?.[1]?.trim() ||
    `${authorLabel} post`;
  const desc =
    pickMeta(html, "og:description") ||
    pickMeta(html, "twitter:description") ||
    pickMeta(html, "description") ||
    "";

  return {
    title: title.slice(0, 120),
    desc:
      desc.slice(0, 2000) ||
      "（页面需登录或未返回摘要，请在浏览器打开链接后复制关键段落）",
    likes: 0,
    collects: 0,
    comments: 0,
    url,
    noteType: "image",
    author: authorLabel,
  };
}

async function fetchToutiaoArticle(url: string): Promise<XhsSearchNote> {
  const html = await fetchHtml(url);
  const title =
    pickMeta(html, "og:title") ||
    html.match(/<title>([^<]+)<\/title>/i)?.[1]?.replace(/_今日头条$/, "") ||
    "头条文章";
  const desc =
    pickMeta(html, "og:description") ||
    stripHtml(
      html.match(/<article[\s\S]*?<\/article>/i)?.[0] ??
        html.match(/class="[^"]*article-content[^"]*"[\s\S]*?<\/motion>/i)?.[0] ??
        ""
    ).slice(0, 2000);

  return {
    title: title.trim().slice(0, 120),
    desc: desc || "（未能提取正文，请手动补充）",
    likes: 0,
    collects: 0,
    comments: 0,
    url,
    noteType: "image",
    author: "今日头条",
  };
}

async function fetchXhsViaMcp(
  mcpUrl: string,
  noteId: string,
  url: string
): Promise<XhsSearchNote> {
  const stub: XhsSearchNote = {
    title: "小红书笔记",
    desc: "",
    likes: 0,
    collects: 0,
    comments: 0,
    noteId,
    url: buildXhsNoteUrl(noteId, url),
    noteType: "unknown",
  };
  return enrichXhsNoteDetail({ mcpUrl, note: stub });
}

async function fetchXhsViaHtml(url: string, noteId?: string): Promise<XhsSearchNote> {
  const html = await fetchHtml(url);
  const title =
    pickMeta(html, "og:title") ||
    pickMeta(html, "twitter:title") ||
    "小红书笔记";
  const desc =
    pickMeta(html, "og:description") ||
    pickMeta(html, "description") ||
    "";
  return {
    title: title.replace(/\s*[-|]\s*小红书.*$/i, "").trim().slice(0, 80),
    desc:
      desc.slice(0, 1500) ||
      "（页面未返回完整正文；建议 MCP 登录后粘贴链接或改用搜索采样）",
    likes: 0,
    collects: 0,
    comments: 0,
    noteId,
    url: buildXhsNoteUrl(noteId ?? "", url),
    noteType: parseXhsNoteType({}),
    author: "小红书",
  };
}

/** 从用户粘贴的链接拉取样本（与 MCP 搜词结果合并用于爆款分析） */
export async function fetchManualResearchSamples(input: {
  urls: string[];
  mcpUrl?: string;
  mcpOnline?: boolean;
  mpDataApiUrl?: string;
  mpDataOnline?: boolean;
  maxUrls?: number;
}): Promise<{ notes: XhsSearchNote[]; warnings: string[] }> {
  const max = Math.min(input.maxUrls ?? 8, 12);
  const unique = [...new Set(input.urls.map((u) => u.trim()).filter(Boolean))].slice(
    0,
    max
  );
  const notes: XhsSearchNote[] = [];
  const warnings: string[] = [];

  for (const raw of unique) {
    const parsed = parseManualSampleUrl(raw);
    if (parsed.platform === "unknown") {
      warnings.push(`无法识别平台，已跳过：${raw.slice(0, 60)}`);
      continue;
    }
    try {
      if (parsed.platform === "xiaohongshu") {
        if (input.mcpOnline && input.mcpUrl && parsed.noteId) {
          const note = await fetchXhsViaMcp(
            input.mcpUrl,
            parsed.noteId,
            parsed.url
          );
          notes.push(note);
          if (
            !note.desc?.trim() ||
            note.title === "小红书笔记" ||
            (note.likes === 0 && note.collects === 0 && !note.author)
          ) {
            warnings.push(
              `小红书 ${parsed.noteId}：MCP 未返回标题/正文/互动数据（可能超时或未登录）。请在 App 打开该链接核对，或重启 MCP 后重试。`
            );
          }
        } else {
          notes.push(await fetchXhsViaHtml(parsed.url, parsed.noteId));
          if (!input.mcpOnline) {
            warnings.push(`小红书 ${parsed.url.slice(0, 40)}…：未连 MCP，仅抓取页面摘要`);
          }
        }
      } else if (parsed.platform === "wechat") {
        if (input.mpDataOnline && input.mpDataApiUrl) {
          const fromDb = await getMpArticleByUrl(
            input.mpDataApiUrl,
            parsed.url
          );
          if (fromDb) {
            notes.push(mpArticleToResearchNote(fromDb));
          } else {
            notes.push(await fetchWechatArticle(parsed.url));
            warnings.push(
              `公众号 ${parsed.url.slice(0, 40)}…：库内未命中，已改用页面抓取`
            );
          }
        } else {
          notes.push(await fetchWechatArticle(parsed.url));
        }
      } else if (parsed.platform === "toutiao") {
        notes.push(await fetchToutiaoArticle(parsed.url));
      } else if (parsed.platform === "x") {
        notes.push(await fetchOgSocialPost(parsed.url, "X (Twitter)"));
      } else if (parsed.platform === "linkedin") {
        notes.push(await fetchOgSocialPost(parsed.url, "LinkedIn"));
      }
    } catch (e) {
      warnings.push(
        `${parsed.platform} ${raw.slice(0, 50)}…：${e instanceof Error ? e.message : String(e)}`
      );
    }
  }

  return { notes, warnings };
}
