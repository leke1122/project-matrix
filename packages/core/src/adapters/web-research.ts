/**
 * 免费互联网搜索：DuckDuckGo / 百度(Jina) / Jina 聚合 / Serper(可选)
 * 无 API Key 时 auto 模式多源合并去重
 */
import { fetchWithTimeout } from "../fetch-timeout.js";
import type { XhsSearchNote } from "./xhs-search.js";
import type { MatrixConfig } from "../config.js";
import { getMpDataConsoleResearchMode } from "../config.js";

export interface WebSearchResultItem {
  title: string;
  url: string;
  snippet: string;
  source?: string;
}

export type WebSearchProvider =
  | "auto"
  | "serper"
  | "jina"
  | "duckduckgo"
  | "baidu"
  | "multi";

export function getWebSearchConfig(config: MatrixConfig) {
  const ws = config.research?.webSearch;
  const raw = (ws?.provider?.trim() || "auto") as WebSearchProvider;
  return {
    enabled: ws?.enabled !== false,
    provider: raw,
    apiKey: ws?.apiKey?.trim() ?? "",
    maxKeywordsPerRun: ws?.maxKeywordsPerRun ?? 4,
    maxResultsPerKeyword: Math.min(ws?.maxResultsPerKeyword ?? 5, 10),
    timeoutMs: ws?.timeoutMs ?? 25_000,
    delayBetweenSearchesMs: ws?.delayBetweenSearchesMs ?? 1200,
    /** auto 无 Key 时启用的免费源 */
    freeProviders: (ws?.freeProviders?.length
      ? ws.freeProviders
      : ["duckduckgo", "baidu", "jina"]) as Array<"duckduckgo" | "baidu" | "jina">,
  };
}

const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

function decodeHtmlEntities(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ");
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

async function searchSerper(
  keyword: string,
  apiKey: string,
  limit: number,
  timeoutMs: number
): Promise<WebSearchResultItem[]> {
  const res = await fetchWithTimeout(
    "https://google.serper.dev/search",
    {
      method: "POST",
      headers: { "X-API-KEY": apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ q: keyword, gl: "cn", hl: "zh-cn", num: limit }),
    },
    timeoutMs
  );
  if (!res.ok) throw new Error(`Serper ${res.status}`);
  const data = (await res.json()) as {
    organic?: Array<{ title?: string; link?: string; snippet?: string }>;
  };
  return (data.organic ?? [])
    .map((o) => ({
      title: String(o.title ?? "").trim(),
      url: String(o.link ?? "").trim(),
      snippet: String(o.snippet ?? "").trim(),
      source: "serper",
    }))
    .filter((x) => x.title && x.url)
    .slice(0, limit);
}

async function searchDuckDuckGo(
  keyword: string,
  limit: number,
  timeoutMs: number
): Promise<WebSearchResultItem[]> {
  const body = new URLSearchParams({ q: keyword.trim() });
  const res = await fetchWithTimeout(
    "https://html.duckduckgo.com/html/",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": UA,
        Accept: "text/html",
      },
      body: body.toString(),
    },
    timeoutMs
  );
  if (!res.ok) throw new Error(`DuckDuckGo ${res.status}`);
  const html = await res.text();
  const items: WebSearchResultItem[] = [];
  const linkRe =
    /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRe =
    /<a[^>]*class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/a>/gi;
  const links: Array<{ url: string; title: string }> = [];
  let m: RegExpExecArray | null;
  while ((m = linkRe.exec(html)) !== null && links.length < limit + 2) {
    let url = m[1].trim();
    if (url.startsWith("//")) url = `https:${url}`;
    const title = stripTags(m[2]).slice(0, 150);
    if (url && title && !url.includes("duckduckgo.com/y.js")) {
      links.push({ url, title });
    }
  }
  const snippets: string[] = [];
  while ((m = snippetRe.exec(html)) !== null && snippets.length < limit + 2) {
    snippets.push(stripTags(m[1]).slice(0, 400));
  }
  for (let i = 0; i < links.length && items.length < limit; i++) {
    items.push({
      title: links[i].title,
      url: links[i].url,
      snippet: snippets[i] ?? links[i].title,
      source: "duckduckgo",
    });
  }
  return items;
}

/** 通过 Jina Reader 读取百度搜索结果页（免 API） */
async function searchBaiduViaJina(
  keyword: string,
  limit: number,
  timeoutMs: number
): Promise<WebSearchResultItem[]> {
  const q = encodeURIComponent(keyword.trim());
  const target = `https://www.baidu.com/s?wd=${q}&rn=${Math.min(limit, 10)}`;
  const res = await fetchWithTimeout(
    `https://r.jina.ai/${target}`,
    {
      headers: { Accept: "text/plain", "User-Agent": UA },
    },
    timeoutMs
  );
  if (!res.ok) throw new Error(`Baidu/Jina ${res.status}`);
  const text = (await res.text()).trim();
  if (text.length < 50) return [];

  const items: WebSearchResultItem[] = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length && items.length < limit; i++) {
    const line = lines[i].trim();
    const urlInLine = line.match(/https?:\/\/[^\s)\]"']+/i)?.[0]?.replace(/[.,;]+$/, "");
    if (!urlInLine || urlInLine.includes("baidu.com/link")) continue;
    const title = line.replace(/https?:\/\/\S+/g, "").replace(/[#*]/g, "").trim().slice(0, 120);
    const next = lines[i + 1]?.trim() ?? "";
    items.push({
      title: title || keyword,
      url: urlInLine,
      snippet: (next.length > 20 ? next : title).slice(0, 450),
      source: "baidu",
    });
  }
  if (items.length === 0 && text.length > 100) {
    items.push({
      title: `${keyword} · 百度摘要`,
      url: target,
      snippet: text.slice(0, 1200),
      source: "baidu",
    });
  }
  return items.slice(0, limit);
}

async function searchJina(
  keyword: string,
  limit: number,
  timeoutMs: number
): Promise<WebSearchResultItem[]> {
  const q = encodeURIComponent(keyword.trim());
  const res = await fetchWithTimeout(`https://s.jina.ai/?q=${q}`, {
    headers: { Accept: "text/plain", "X-Respond-With": "markdown" },
  }, timeoutMs);
  if (!res.ok) throw new Error(`Jina Search ${res.status}`);
  const text = (await res.text()).trim();
  if (!text || text.length < 40) return [];

  const items: WebSearchResultItem[] = [];
  const blocks = text.split(/\n(?=\d+\.\s|\[\d+\]|\*\*http)/);
  for (const block of blocks.slice(0, limit + 2)) {
    const urlMatch =
      block.match(/https?:\/\/[^\s)\]"']+/i)?.[0]?.replace(/[.,;]+$/, "") ?? "";
    const titleMatch = block.match(/^#+\s*(.+)$/m) ?? block.match(/^\d+\.\s*(.+)$/m);
    const title =
      titleMatch?.[1]?.replace(/\*\*/g, "").trim().slice(0, 120) ||
      block.split("\n")[0]?.replace(/^\d+\.\s*/, "").slice(0, 120) ||
      keyword;
    const snippet = block.replace(/https?:\/\/\S+/g, "").replace(/[#*]/g, "").trim().slice(0, 500);
    if (urlMatch || snippet.length > 30) {
      items.push({
        title: title || keyword,
        url: urlMatch || `https://s.jina.ai/?q=${q}`,
        snippet: snippet || title,
        source: "jina",
      });
    }
  }
  if (items.length === 0 && text.length > 80) {
    items.push({
      title: `${keyword} · 互联网摘要`,
      url: `https://s.jina.ai/?q=${q}`,
      snippet: text.slice(0, 1200),
      source: "jina",
    });
  }
  return items.slice(0, limit);
}

function dedupeItems(items: WebSearchResultItem[]): WebSearchResultItem[] {
  const seen = new Set<string>();
  const out: WebSearchResultItem[] = [];
  for (const it of items) {
    const key = (it.url || it.title).toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(it);
  }
  return out;
}

async function runSingleProvider(
  provider: "serper" | "jina" | "duckduckgo" | "baidu",
  keyword: string,
  config: MatrixConfig,
  limit: number,
  timeoutMs: number
): Promise<WebSearchResultItem[]> {
  switch (provider) {
    case "serper": {
      const key = getWebSearchConfig(config).apiKey;
      if (!key) throw new Error("Serper 需要 apiKey");
      return searchSerper(keyword, key, limit, timeoutMs);
    }
    case "duckduckgo":
      return searchDuckDuckGo(keyword, limit, timeoutMs);
    case "baidu":
      return searchBaiduViaJina(keyword, limit, timeoutMs);
    case "jina":
      return searchJina(keyword, limit, timeoutMs);
  }
}

/** 多源免费搜索并合并 */
export async function searchWebKeywordMulti(
  keyword: string,
  config: MatrixConfig
): Promise<{ items: WebSearchResultItem[]; providersUsed: string[] }> {
  const cfg = getWebSearchConfig(config);
  const limit = cfg.maxResultsPerKeyword;
  const providersUsed: string[] = [];
  let merged: WebSearchResultItem[] = [];

  if (cfg.provider === "serper" || (cfg.provider === "auto" && cfg.apiKey)) {
    try {
      const items = await runSingleProvider("serper", keyword, config, limit, cfg.timeoutMs);
      providersUsed.push("serper");
      merged = dedupeItems([...merged, ...items]);
    } catch {
      /* fallback to free */
    }
  }

  const freeList =
    cfg.provider === "multi" || cfg.provider === "auto"
      ? cfg.freeProviders
      : cfg.provider === "duckduckgo" || cfg.provider === "baidu" || cfg.provider === "jina"
        ? [cfg.provider]
        : cfg.freeProviders;

  for (const p of freeList) {
    if (merged.length >= limit) break;
    try {
      const items = await runSingleProvider(p, keyword, config, limit, cfg.timeoutMs);
      if (items.length) providersUsed.push(p);
      merged = dedupeItems([...merged, ...items]);
    } catch {
      /* 单源失败继续 */
    }
  }

  return {
    items: merged.slice(0, limit),
    providersUsed: providersUsed.length ? providersUsed : ["none"],
  };
}

export async function searchWebKeyword(
  keyword: string,
  config: MatrixConfig
): Promise<{ items: WebSearchResultItem[]; providerUsed: string }> {
  const { items, providersUsed } = await searchWebKeywordMulti(keyword, config);
  return {
    items,
    providerUsed: providersUsed.join("+"),
  };
}

export function webItemsToResearchNotes(items: WebSearchResultItem[]): XhsSearchNote[] {
  const sourceLabel: Record<string, string> = {
    serper: "Google/Serper",
    duckduckgo: "DuckDuckGo",
    baidu: "百度搜索",
    jina: "Jina 摘要",
  };
  return items.map((item) => ({
    title: item.title.slice(0, 120),
    desc: item.snippet.slice(0, 2500),
    likes: 0,
    collects: 0,
    comments: 0,
    url: item.url,
    noteType: "image" as const,
    author: sourceLabel[item.source ?? ""] ?? "网页检索",
  }));
}

export async function fetchWebResearchSamples(input: {
  config: MatrixConfig;
  keywords: string[];
  maxKeywords?: number;
  fastMode?: boolean;
}): Promise<{
  samples: Array<{ keyword: string; notes: XhsSearchNote[]; searchWarning?: string }>;
  warnings: string[];
  providerUsed?: string;
}> {
  const cfg = getWebSearchConfig(input.config);
  const maxKw = Math.min(
    input.maxKeywords ?? (input.fastMode ? 3 : cfg.maxKeywordsPerRun),
    8
  );
  const terms = [...new Set(input.keywords.map((k) => k.trim()).filter(Boolean))].slice(0, maxKw);
  const warnings: string[] = [];
  const samples: Array<{ keyword: string; notes: XhsSearchNote[]; searchWarning?: string }> = [];
  let providerUsed: string | undefined;

  if (!terms.length) {
    return { samples, warnings: ["无可用关键词，跳过互联网检索"] };
  }

  for (const term of terms) {
    try {
      const { items, providerUsed: p } = await searchWebKeyword(term, input.config);
      providerUsed = p;
      const notes = webItemsToResearchNotes(items);
      samples.push({
        keyword: `互联网·${term}`,
        notes,
        searchWarning:
          notes.length > 0
            ? `来源：${p}（免费多源）`
            : `互联网检索「${term}」无结果`,
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      warnings.push(`互联网·${term}：${msg}`);
      samples.push({ keyword: `互联网·${term}`, notes: [], searchWarning: msg });
    }
    await new Promise((r) => setTimeout(r, cfg.delayBetweenSearchesMs));
  }

  return { samples, warnings, providerUsed };
}

export function resolveResearchSources(input: {
  config: MatrixConfig;
  isExpert: boolean;
  useXhsMcp?: boolean;
  useMpDataConsole?: boolean;
  useWebSearch?: boolean;
  useToolKnowledgeBase?: boolean;
  researchSources?: {
    xiaohongshu?: boolean;
    wechatMp?: boolean;
    web?: boolean;
    toolKnowledgeBase?: boolean;
  };
}): {
  xiaohongshu: boolean;
  wechatMp: boolean;
  web: boolean;
  toolKnowledgeBase: boolean;
} {
  if (input.researchSources && typeof input.researchSources === "object") {
    return {
      xiaohongshu: input.researchSources.xiaohongshu === true,
      wechatMp: input.researchSources.wechatMp === true,
      web: input.researchSources.web === true,
      toolKnowledgeBase: input.researchSources.toolKnowledgeBase !== false,
    };
  }
  const def = input.config.expert?.defaultResearchSources;
  const kb = input.config.research?.toolKnowledgeBase;
  return {
    xiaohongshu: input.useXhsMcp === true,
    wechatMp:
      input.useMpDataConsole === undefined
        ? input.isExpert
          ? def?.wechatMp !== false
          : getMpDataConsoleResearchMode(input.config).enabled
        : input.useMpDataConsole === true,
    web:
      input.useWebSearch === undefined
        ? input.isExpert
          ? def?.web !== false
          : false
        : input.useWebSearch === true,
    toolKnowledgeBase:
      input.useToolKnowledgeBase === undefined
        ? input.isExpert && kb?.enabled !== false
        : input.useToolKnowledgeBase === true,
  };
}

export async function probeWebSearch(config: MatrixConfig): Promise<{
  available: boolean;
  provider: string;
  message: string;
}> {
  const cfg = getWebSearchConfig(config);
  if (!cfg.enabled) {
    return { available: false, provider: "off", message: "未启用互联网检索" };
  }
  try {
    const { providersUsed, items } = await searchWebKeywordMulti("SME digital tools", config);
    return {
      available: items.length > 0,
      provider: providersUsed.join("+"),
      message:
        items.length > 0
          ? `可用 · ${providersUsed.join(" + ")} · ${items.length} 条`
          : "未返回结果，请检查网络",
    };
  } catch (e) {
    return {
      available: false,
      provider: "multi",
      message: e instanceof Error ? e.message : String(e),
    };
  }
}
