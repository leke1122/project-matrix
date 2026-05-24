import { fetchWithTimeout } from "../fetch-timeout.js";

const XHS_FETCH_TIMEOUT_MS = 6_000;

/** 探测 xiaohongshu-mcp 是否在线（避免长时间卡住） */
export async function probeXhsMcp(mcpUrl: string): Promise<boolean> {
  const base = mcpUrl.replace(/\/$/, "");
  const urls = [`${base}/health`, `${base}/api/health`, base];
  for (const url of urls) {
    try {
      const res = await fetchWithTimeout(url, { method: "GET" }, 3_000);
      if (res.ok) return true;
    } catch {
      /* try next */
    }
  }
  return false;
}

/** 尝试通过本机 xiaohongshu-mcp 搜索笔记（需已启动并登录） */
export interface XhsSearchNote {
  title: string;
  desc: string;
  likes: number;
  collects: number;
  comments: number;
  noteId?: string;
  url?: string;
}

function num(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string") return parseInt(v.replace(/\D/g, ""), 10) || 0;
  return 0;
}

function normalizeItem(raw: Record<string, unknown>): XhsSearchNote | null {
  const title = String(
    raw.title ?? raw.note_title ?? raw.display_title ?? ""
  ).trim();
  const desc = String(
    raw.desc ?? raw.description ?? raw.content ?? raw.note_desc ?? ""
  ).trim();
  if (!title && !desc) return null;

  const interact = (raw.interact_info ?? raw.interaction ?? raw.stats) as
    | Record<string, unknown>
    | undefined;

  return {
    title: title || desc.slice(0, 40),
    desc,
    likes: num(raw.liked_count ?? interact?.liked_count ?? raw.likes),
    collects: num(raw.collected_count ?? interact?.collected_count ?? raw.collects),
    comments: num(raw.comment_count ?? interact?.comment_count ?? raw.comments),
    noteId: String(raw.note_id ?? raw.id ?? ""),
    url: String(raw.url ?? raw.note_url ?? ""),
  };
}

function extractList(payload: unknown): Record<string, unknown>[] {
  if (!payload || typeof payload !== "object") return [];
  const o = payload as Record<string, unknown>;
  const candidates = [
    o.items,
    o.feeds,
    o.notes,
    o.data,
    (o.data as Record<string, unknown>)?.items,
    (o.data as Record<string, unknown>)?.feeds,
  ];
  for (const c of candidates) {
    if (Array.isArray(c)) return c as Record<string, unknown>[];
  }
  return [];
}

export async function searchXiaohongshuNotes(input: {
  mcpUrl: string;
  keyword: string;
  limit?: number;
}): Promise<{ notes: XhsSearchNote[]; source: string; warning?: string }> {
  const base = input.mcpUrl.replace(/\/$/, "");
  const limit = input.limit ?? 15;
  const endpoints = [
    { method: "POST" as const, url: `${base}/api/search`, body: { keyword: input.keyword, limit } },
    { method: "POST" as const, url: `${base}/api/feeds/search`, body: { keyword: input.keyword } },
    { method: "GET" as const, url: `${base}/api/search?keyword=${encodeURIComponent(input.keyword)}` },
  ];

  const errors: string[] = [];

  for (const ep of endpoints) {
    try {
      const res = await fetchWithTimeout(
        ep.url,
        {
          method: ep.method,
          headers: { "Content-Type": "application/json" },
          body: ep.method === "POST" ? JSON.stringify(ep.body ?? {}) : undefined,
        },
        XHS_FETCH_TIMEOUT_MS
      );
      if (!res.ok) {
        errors.push(`${ep.url} → ${res.status}`);
        continue;
      }
      const data = await res.json();
      const list = extractList(data);
      const notes = list
        .map((item) => normalizeItem(item))
        .filter((n): n is XhsSearchNote => n !== null)
        .sort(
          (a, b) =>
            b.collects + b.likes * 0.5 - (a.collects + a.likes * 0.5)
        )
        .slice(0, limit);

      if (notes.length > 0) {
        return { notes, source: ep.url };
      }
    } catch (e) {
      errors.push(`${ep.url} → ${e instanceof Error ? e.message : String(e)}`);
    }
  }

  return {
    notes: [],
    source: "none",
    warning:
      "未能从小红书 MCP 拉到搜索结果。请确认 xiaohongshu-mcp 已启动并已扫码登录。将仅基于 AI 关键词做结构建议。详情: " +
      errors.slice(0, 3).join("; "),
  };
}
