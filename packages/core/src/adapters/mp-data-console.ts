import { fetchWithTimeout } from "../fetch-timeout.js";
import type { XhsSearchNote } from "./xhs-search.js";

const DEFAULT_API_BASE = "http://127.0.0.1:18011";
const API_PREFIX = "/api/v1";

export interface MpDataArticle {
  id: string;
  mp_id: string;
  title: string;
  url: string;
  digest?: string | null;
  author?: string | null;
  publish_ts?: number | null;
  content_text?: string | null;
  content_html?: string | null;
  mp_nickname?: string;
  mp_alias?: string;
}

export interface MpDataConsoleStatus {
  online: boolean;
  apiBaseUrl: string;
  message: string;
  mpCount?: number;
  articleCount?: number;
  articlesWithText?: number;
  hint?: string;
}

interface ApiEnvelope<T = unknown> {
  ok?: boolean;
  message?: string;
  data?: T;
}

function normalizeApiBase(raw: string): string {
  return (raw?.trim() || DEFAULT_API_BASE).replace(/\/$/, "");
}

async function mpApiGet<T>(
  apiBaseUrl: string,
  path: string,
  timeoutMs = 12_000
): Promise<T | null> {
  const base = normalizeApiBase(apiBaseUrl);
  const url = `${base}${API_PREFIX}${path}`;
  const res = await fetchWithTimeout(url, { method: "GET" }, timeoutMs);
  if (!res.ok) return null;
  const json = (await res.json()) as ApiEnvelope<T>;
  if (json.ok === false) return null;
  return (json.data ?? json) as T;
}

/** 探测 mp-data-console 后端是否在线 */
export async function probeMpDataConsole(apiBaseUrl: string): Promise<boolean> {
  try {
    const data = await mpApiGet<{ total?: number }>(
      apiBaseUrl,
      "/articles?limit=1&offset=0",
      5_000
    );
    return data != null;
  } catch {
    return false;
  }
}

export async function getMpDataConsoleStatus(
  apiBaseUrl: string
): Promise<MpDataConsoleStatus> {
  const base = normalizeApiBase(apiBaseUrl);
  try {
    const [mps, articles] = await Promise.all([
      mpApiGet<{ total?: number; list?: unknown[] }>(base, "/mps?limit=1"),
      mpApiGet<{ total?: number; list?: MpDataArticle[] }>(
        base,
        "/articles?limit=1"
      ),
    ]);
    if (mps == null && articles == null) {
      return {
        online: false,
        apiBaseUrl: base,
        message: `未连接（${base}）`,
        hint: "请在本机运行 mp-data-console（默认后端 18011），并在控制台抓取对标公众号正文。",
      };
    }
    const mpCount = mps?.total ?? 0;
    const articleCount = articles?.total ?? 0;
    const withText = (articles?.list ?? []).filter((a) =>
      (a.content_text ?? "").trim()
    ).length;
    return {
      online: true,
      apiBaseUrl: base,
      mpCount,
      articleCount,
      articlesWithText: withText > 0 ? withText : undefined,
      message:
        articleCount > 0
          ? `已连接 · ${mpCount} 个公众号 · ${articleCount} 篇文章`
          : `已连接 · 库内暂无文章，请先在 mp-data-console 抓取对标号`,
      hint:
        articleCount > 0
          ? undefined
          : "打开 mp-data-console 前端扫码登录，搜索并抓取 1～2 个对标公众号（含正文）。",
    };
  } catch (e) {
    const raw = e instanceof Error ? e.message : String(e);
    const refused =
      /fetch failed|ECONNREFUSED|connection refused|无法连接|connect/i.test(raw);
    return {
      online: false,
      apiBaseUrl: base,
      message: refused
        ? `后端未启动（${base}），请点击「启动服务」或重启 Matrix 控制台`
        : raw,
      hint: refused
        ? "安装完成后需启动后端；若已点启动仍失败，请在终端执行 npm run dev 重启控制台"
        : "确认 mp-data-console 后端已启动：http://127.0.0.1:18011/docs",
    };
  }
}

export async function listMpDataArticles(input: {
  apiBaseUrl: string;
  keyword?: string;
  mpId?: string;
  limit?: number;
  offset?: number;
}): Promise<{ articles: MpDataArticle[]; total: number }> {
  const limit = Math.min(input.limit ?? 10, 20);
  const offset = input.offset ?? 0;
  const params = new URLSearchParams({
    limit: String(limit),
    offset: String(offset),
  });
  if (input.keyword?.trim()) params.set("keyword", input.keyword.trim());
  if (input.mpId?.trim()) params.set("mp_id", input.mpId.trim());

  const data = await mpApiGet<{ total?: number; list?: MpDataArticle[] }>(
    input.apiBaseUrl,
    `/articles?${params.toString()}`
  );
  return {
    articles: data?.list ?? [],
    total: data?.total ?? 0,
  };
}

export async function getMpDataArticleDetail(input: {
  apiBaseUrl: string;
  articleId: string;
}): Promise<MpDataArticle | null> {
  const data = await mpApiGet<MpDataArticle>(
    input.apiBaseUrl,
    `/articles/${encodeURIComponent(input.articleId)}`
  );
  return data ?? null;
}

/** 按 URL 从本地库读取公众号文章（优先全文 content_text） */
export async function getMpArticleByUrl(
  apiBaseUrl: string,
  url: string
): Promise<MpDataArticle | null> {
  const normalized = url.trim();
  if (!normalized) return null;

  const pathKey =
    normalized.match(/\/s\/([A-Za-z0-9_-]+)/)?.[1] ??
    normalized.slice(-24);
  const { articles } = await listMpDataArticles({
    apiBaseUrl,
    keyword: pathKey,
    limit: 30,
  });

  const exact =
    articles.find((a) => a.url === normalized) ??
    articles.find(
      (a) => a.url.split("?")[0] === normalized.split("?")[0]
    );
  if (!exact) return null;

  if ((exact.content_text ?? "").trim().length > 80) return exact;
  const detail = await getMpDataArticleDetail({
    apiBaseUrl,
    articleId: exact.id,
  });
  return detail ?? exact;
}

export function mpArticleToResearchNote(
  article: MpDataArticle,
  mpLabel?: string
): XhsSearchNote {
  const body =
    (article.content_text ?? "").trim() ||
    (article.digest ?? "").trim() ||
    "（库内无正文，请在 mp-data-console 刷新该文）";
  const author =
    article.author?.trim() ||
    mpLabel ||
    article.mp_nickname ||
    article.mp_alias ||
    "微信公众号";

  return {
    title: article.title.slice(0, 120),
    desc: body.slice(0, 2500),
    likes: 0,
    collects: 0,
    comments: 0,
    url: article.url,
    noteType: "image",
    author,
  };
}

async function resolveBenchmarkMpIds(
  apiBaseUrl: string,
  names: string[]
): Promise<Array<{ id: string; nickname: string }>> {
  if (!names.length) return [];
  const data = await mpApiGet<{ list?: Array<{ id: string; nickname: string; alias?: string }> }>(
    apiBaseUrl,
    "/mps?limit=100"
  );
  const list = data?.list ?? [];
  const wanted = names.map((n) => n.trim().toLowerCase()).filter(Boolean);
  return list.filter((mp) => {
    const nick = (mp.nickname ?? "").toLowerCase();
    const alias = (mp.alias ?? "").toLowerCase();
    return wanted.some((w) => nick.includes(w) || alias.includes(w) || w.includes(nick));
  });
}

/** 用调研关键词在 mp-data-console 本地库搜公众号对标文章 */
export async function fetchMpDataResearchSamples(input: {
  apiBaseUrl: string;
  keywords: string[];
  maxKeywords?: number;
  articlesPerKeyword?: number;
  benchmarkMpNames?: string[];
}): Promise<{
  samples: Array<{
    keyword: string;
    notes: XhsSearchNote[];
    searchWarning?: string;
  }>;
  warnings: string[];
}> {
  const maxKw = Math.min(input.maxKeywords ?? 4, 8);
  const perKw = Math.min(input.articlesPerKeyword ?? 5, 10);
  const terms = [...new Set(input.keywords.map((k) => k.trim()).filter(Boolean))].slice(
    0,
    maxKw
  );
  const warnings: string[] = [];
  const samples: Array<{
    keyword: string;
    notes: XhsSearchNote[];
    searchWarning?: string;
  }> = [];

  if (!terms.length) {
    return { samples, warnings: ["无可用关键词，跳过公众号库检索"] };
  }

  const benchmarkMps = await resolveBenchmarkMpIds(
    input.apiBaseUrl,
    input.benchmarkMpNames ?? []
  );
  const restrictMp = benchmarkMps.length > 0;

  for (const term of terms) {
    const notes: XhsSearchNote[] = [];
    const seenUrls = new Set<string>();

    if (restrictMp) {
      for (const mp of benchmarkMps) {
        const { articles } = await listMpDataArticles({
          apiBaseUrl: input.apiBaseUrl,
          keyword: term,
          mpId: mp.id,
          limit: perKw,
        });
        for (const a of articles) {
          if (seenUrls.has(a.url)) continue;
          seenUrls.add(a.url);
          let full = a;
          if (!(a.content_text ?? "").trim()) {
            const detail = await getMpDataArticleDetail({
              apiBaseUrl: input.apiBaseUrl,
              articleId: a.id,
            });
            if (detail) full = detail;
          }
          notes.push(mpArticleToResearchNote(full, mp.nickname));
          if (notes.length >= perKw) break;
        }
        if (notes.length >= perKw) break;
      }
    } else {
      const { articles, total } = await listMpDataArticles({
        apiBaseUrl: input.apiBaseUrl,
        keyword: term,
        limit: perKw,
      });
      for (const a of articles) {
        if (seenUrls.has(a.url)) continue;
        seenUrls.add(a.url);
        let full = a;
        if (!(a.content_text ?? "").trim()) {
          const detail = await getMpDataArticleDetail({
            apiBaseUrl: input.apiBaseUrl,
            articleId: a.id,
          });
          if (detail) full = detail;
        }
        notes.push(mpArticleToResearchNote(full));
      }
      if (total === 0) {
        warnings.push(`公众号库：关键词「${term}」无匹配文章`);
      }
    }

    samples.push({
      keyword: `公众号库·${term}`,
      notes,
      searchWarning:
        notes.length === 0
          ? restrictMp
            ? `库内对标号无「${term}」相关文章（已限定 ${benchmarkMps.length} 个公众号）`
            : `库内无「${term}」相关文章，请在 mp-data-console 抓取更多对标内容`
          : restrictMp
            ? `来源：mp-data-console 本地库（限定 ${benchmarkMps.map((m) => m.nickname).join("、")}）`
            : "来源：mp-data-console 本地 SQLite 正文库",
    });
  }

  return { samples, warnings };
}

/** 在 mp-data-console 中搜索可订阅的对标公众号（需已登录微信后台） */
export async function searchMpAccountsViaConsole(
  apiBaseUrl: string,
  keyword: string,
  limit = 8
): Promise<Array<{ fakeid: string; nickname: string; alias?: string }>> {
  const data = await mpApiGet<{
    list?: Array<{ fakeid: string; nickname: string; alias?: string }>;
  }>(
    apiBaseUrl,
    `/mps/search?keyword=${encodeURIComponent(keyword)}&limit=${limit}`
  );
  return data?.list ?? [];
}
