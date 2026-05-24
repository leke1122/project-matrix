import { fetchWithTimeout } from "../fetch-timeout.js";

const XHS_FETCH_TIMEOUT_MS = 6_000;

export interface XhsMcpStatus {
  online: boolean;
  loggedIn: boolean;
  mcpUrl: string;
  message: string;
  hint?: string;
  loginStatusUrl?: string;
  qrcodeApiUrl?: string;
}

const DEFAULT_XHS_MCP = "http://127.0.0.1:18060";

function normalizeMcpBase(mcpUrl: string): string {
  const base = (mcpUrl?.trim() || DEFAULT_XHS_MCP).replace(/\/$/, "");
  return base || DEFAULT_XHS_MCP;
}

function parseLoggedIn(payload: unknown): boolean | null {
  if (!payload || typeof payload !== "object") return null;
  const root = payload as Record<string, unknown>;
  const o =
    root.data && typeof root.data === "object"
      ? (root.data as Record<string, unknown>)
      : root;

  for (const key of [
    "is_logged_in",
    "logged_in",
    "loggedIn",
    "isLoggedIn",
  ] as const) {
    if (typeof o[key] === "boolean") return o[key] as boolean;
  }
  const status = String(o.status ?? o.login_status ?? "").toLowerCase();
  if (status.includes("logged") || status === "ok" || status === "success") {
    return true;
  }
  if (status.includes("not") || status === "fail" || status === "error") {
    return false;
  }
  return null;
}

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

async function checkXhsLoggedIn(base: string): Promise<boolean> {
  const paths = ["/api/v1/login/status", "/api/login/status"];
  for (const p of paths) {
    try {
      const res = await fetchWithTimeout(`${base}${p}`, { method: "GET" }, 5_000);
      if (!res.ok) continue;
      const data = await res.json();
      const parsed = parseLoggedIn(data);
      if (parsed !== null) return parsed;
    } catch {
      /* try next */
    }
  }
  return false;
}

/** 调研用小号 MCP 综合状态（在线 + 是否已扫码登录） */
export async function getXhsMcpStatus(mcpUrl: string): Promise<XhsMcpStatus> {
  const base = normalizeMcpBase(mcpUrl);
  const online = await probeXhsMcp(base);
  if (!online) {
    return {
      online: false,
      loggedIn: false,
      mcpUrl: base,
      message: "小号 MCP 未启动",
      hint:
        "请先在本机启动 xiaohongshu-mcp（默认 http://127.0.0.1:18060），再点「刷新状态」或「获取登录二维码」。",
    };
  }

  const loggedIn = await checkXhsLoggedIn(base);
  return {
    online: true,
    loggedIn,
    mcpUrl: base,
    loginStatusUrl: `${base}/api/v1/login/status`,
    qrcodeApiUrl: `${base}/api/v1/login/qrcode`,
    message: loggedIn
      ? "小号 MCP 已登录，可搜关键词样本"
      : "MCP 已在线，但尚未登录。请获取二维码并用小红书 App 扫码。",
    hint: loggedIn
      ? undefined
      : "扫码后点「刷新状态」，显示已登录再开始调研。",
  };
}

function pickQrcodeImage(payload: unknown): string | undefined {
  if (!payload || typeof payload !== "object") return undefined;
  const root = payload as Record<string, unknown>;
  const o =
    root.data && typeof root.data === "object"
      ? (root.data as Record<string, unknown>)
      : root;

  for (const key of ["img", "image", "qrcode", "qr_code", "base64"] as const) {
    const v = o[key];
    if (typeof v === "string" && v.trim()) {
      const s = v.trim();
      if (s.startsWith("data:image")) return s;
      if (/^[A-Za-z0-9+/=]+$/.test(s.slice(0, 80))) {
        return `data:image/png;base64,${s}`;
      }
      return s;
    }
  }
  return undefined;
}

/** 向 MCP 请求登录二维码（供控制台展示） */
export async function fetchXhsLoginQrcode(mcpUrl: string): Promise<{
  ok: boolean;
  alreadyLoggedIn?: boolean;
  imageDataUrl?: string;
  message?: string;
  mcpUrl: string;
}> {
  const base = normalizeMcpBase(mcpUrl);
  const online = await probeXhsMcp(base);
  if (!online) {
    return {
      ok: false,
      mcpUrl: base,
      message: `MCP 未连接（${base}）。请先启动 xiaohongshu-mcp 服务。`,
    };
  }

  const loggedIn = await checkXhsLoggedIn(base);
  if (loggedIn) {
    return {
      ok: true,
      alreadyLoggedIn: true,
      mcpUrl: base,
      message: "当前已登录，无需扫码。",
    };
  }

  const paths = ["/api/v1/login/qrcode", "/api/login/qrcode"];
  for (const p of paths) {
    try {
      const res = await fetchWithTimeout(`${base}${p}`, { method: "GET" }, 25_000);
      if (!res.ok) continue;
      const data = await res.json();
      const again = parseLoggedIn(data);
      if (again === true) {
        return {
          ok: true,
          alreadyLoggedIn: true,
          mcpUrl: base,
          message: "扫码已完成，当前已登录。",
        };
      }
      const imageDataUrl = pickQrcodeImage(data);
      if (imageDataUrl) {
        return {
          ok: true,
          imageDataUrl,
          mcpUrl: base,
          message: "请用小红书 App 扫码登录（二维码约 3 分钟内有效）。",
        };
      }
    } catch {
      /* try next */
    }
  }

  return {
    ok: false,
    mcpUrl: base,
    message:
      "未能从 MCP 获取二维码。可在浏览器打开 " +
      `${base}/api/v1/login/qrcode` +
      " 查看，或用 MCP Inspector 调用 get_login_qrcode。",
  };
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
