import { fetchWithTimeout } from "../fetch-timeout.js";
import {
  buildXhsNoteUrl,
  parseXhsNoteType,
  type XhsNoteType,
} from "./xhs-note-meta.js";

export type { XhsNoteType };

const XHS_FETCH_TIMEOUT_MS = 6_000;

export interface XhsMcpStatus {
  online: boolean;
  loggedIn: boolean;
  mcpUrl: string;
  message: string;
  hint?: string;
  loginStatusUrl?: string;
  qrcodeApiUrl?: string;
  defenderBlocked?: boolean;
  /** 小红书风控：请求过于频繁 / 安全验证页 */
  rateLimited?: boolean;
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

async function checkXhsLoggedIn(base: string): Promise<{
  loggedIn: boolean;
  defenderBlocked?: boolean;
  rateLimited?: boolean;
  errorMessage?: string;
}> {
  const paths = ["/api/v1/login/status", "/api/login/status"];
  for (const p of paths) {
    try {
      const res = await fetchWithTimeout(`${base}${p}`, { method: "GET" }, 15_000);
      if (!res.ok) {
        const errText = await readMcpErrorBody(res);
        const parsed = parseMcpBrowserError(errText);
        if (parsed.rateLimited) {
          return {
            loggedIn: false,
            rateLimited: true,
            errorMessage: parsed.message,
          };
        }
        if (parsed.defenderBlocked) {
          return { loggedIn: false, defenderBlocked: true, errorMessage: parsed.message };
        }
        continue;
      }
      const data = await res.json();
      const parsed = parseLoggedIn(data);
      if (parsed !== null) return { loggedIn: parsed };
    } catch {
      /* try next */
    }
  }
  return { loggedIn: false };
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

  const login = await checkXhsLoggedIn(base);
  return {
    online: true,
    loggedIn: login.loggedIn,
    defenderBlocked: login.defenderBlocked,
    rateLimited: login.rateLimited,
    mcpUrl: base,
    loginStatusUrl: `${base}/api/v1/login/status`,
    qrcodeApiUrl: `${base}/api/v1/login/qrcode`,
    message: login.loggedIn
      ? "小号 MCP 已登录，可搜关键词样本"
      : login.rateLimited && login.errorMessage
        ? login.errorMessage
        : login.defenderBlocked && login.errorMessage
          ? login.errorMessage
          : "MCP 已在线，但尚未登录。请获取二维码或用登录窗口扫码。",
    hint: login.loggedIn
      ? undefined
      : login.rateLimited
        ? "风控冷却中：勿重复点按钮。等待 20～40 分钟后只试「打开登录窗口」一次，或先「清除登录缓存」。"
        : login.defenderBlocked
          ? "Windows 安全中心可能拦截了浏览器组件。请先加排除项，再点「打开登录窗口」。"
          : "扫码后点「刷新状态」，显示已登录再开始调研。",
  };
}

function parseMcpBrowserError(body: string): {
  defenderBlocked: boolean;
  rateLimited: boolean;
  message: string;
} {
  const lower = body.toLowerCase();
  const rateLimited =
    lower.includes("too frequent") ||
    lower.includes("try again later") ||
    body.includes("过于频繁") ||
    body.includes("请求过于频繁") ||
    lower.includes("security verification") ||
    body.includes("安全验证");

  const defenderBlocked =
    !rateLimited &&
    (body.includes('"Err":225') ||
      body.includes("Err:225") ||
      lower.includes("leakless") ||
      lower.includes("virus") ||
      body.includes("恶意"));

  if (rateLimited) {
    return {
      defenderBlocked: false,
      rateLimited: true,
      message:
        "小红书风控：登录请求过于频繁（Security Verification / Try again later）。请停止反复点「获取二维码」和「打开登录窗口」，等待 20～40 分钟后再试；或先点「清除登录缓存」后只试一次。",
    };
  }

  if (defenderBlocked) {
    return {
      defenderBlocked: true,
      rateLimited: false,
      message:
        "Windows 安全中心拦截了 MCP 浏览器组件（leakless.exe，错误 225）。请先将 E:\\tools\\xiaohongshu-mcp 加入 Defender 排除项，然后点「打开登录窗口」扫码。",
    };
  }
  return {
    defenderBlocked: false,
    rateLimited: false,
    message: body.slice(0, 240) || "MCP 登录接口异常",
  };
}

async function readMcpErrorBody(res: Response): Promise<string> {
  try {
    return await res.text();
  } catch {
    return "";
  }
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
  defenderBlocked?: boolean;
  rateLimited?: boolean;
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

  const login = await checkXhsLoggedIn(base);
  if (login.rateLimited) {
    return {
      ok: false,
      rateLimited: true,
      mcpUrl: base,
      message: login.errorMessage || parseMcpBrowserError("too frequent").message,
    };
  }
  if (login.defenderBlocked) {
    return {
      ok: false,
      defenderBlocked: true,
      mcpUrl: base,
      message: login.errorMessage || parseMcpBrowserError("leakless").message,
    };
  }
  if (login.loggedIn) {
    return {
      ok: true,
      alreadyLoggedIn: true,
      mcpUrl: base,
      message: "当前已登录，无需扫码。",
    };
  }

  let defenderBlocked = false;
  let rateLimited = false;
  const paths = ["/api/v1/login/qrcode", "/api/login/qrcode"];
  for (const p of paths) {
    try {
      const res = await fetchWithTimeout(`${base}${p}`, { method: "GET" }, 45_000);
      if (!res.ok) {
        const errText = await readMcpErrorBody(res);
        const err = parseMcpBrowserError(errText);
        if (err.rateLimited) {
          rateLimited = true;
          return {
            ok: false,
            rateLimited: true,
            mcpUrl: base,
            message: err.message,
          };
        }
        if (err.defenderBlocked) {
          defenderBlocked = true;
          return {
            ok: false,
            defenderBlocked: true,
            mcpUrl: base,
            message: err.message,
          };
        }
        continue;
      }
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("image/")) {
        const buf = Buffer.from(await res.arrayBuffer());
        const mime = contentType.split(";")[0].trim() || "image/png";
        return {
          ok: true,
          imageDataUrl: `data:${mime};base64,${buf.toString("base64")}`,
          mcpUrl: base,
          message: "请用小红书 App 扫码登录（二维码约 3 分钟内有效）。",
        };
      }
      const data = await res.json();
      const dataText = JSON.stringify(data);
      const issue = parseMcpBrowserError(dataText);
      if (issue.rateLimited) {
        return {
          ok: false,
          rateLimited: true,
          mcpUrl: base,
          message: issue.message,
        };
      }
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

  if (rateLimited) {
    return {
      ok: false,
      rateLimited: true,
      mcpUrl: base,
      message: parseMcpBrowserError("too frequent").message,
    };
  }

  if (defenderBlocked) {
    return {
      ok: false,
      defenderBlocked: true,
      mcpUrl: base,
      message: parseMcpBrowserError("leakless").message,
    };
  }

  return {
    ok: false,
    mcpUrl: base,
    message:
      "未能从 MCP 获取二维码。若登录窗口出现「Requests too frequent」，请等待 20～40 分钟后再试；否则点「打开登录窗口」或将 E:\\tools\\xiaohongshu-mcp 加入 Defender 排除项。",
  };
}

/** 清除 MCP 本地 cookies，便于风控冷却后重新登录 */
export async function clearXhsMcpCookies(mcpUrl: string): Promise<{
  ok: boolean;
  message: string;
}> {
  const base = normalizeMcpBase(mcpUrl);
  if (!(await probeXhsMcp(base))) {
    return { ok: false, message: `MCP 未连接（${base}）` };
  }
  const paths = ["/api/v1/login/cookies", "/api/login/cookies"];
  for (const p of paths) {
    try {
      const res = await fetchWithTimeout(`${base}${p}`, { method: "DELETE" }, 15_000);
      if (res.ok) {
        return {
          ok: true,
          message:
            "已清除 MCP 登录缓存。请等待 15～30 分钟后再点「打开登录窗口」（勿连续点获取二维码）。",
        };
      }
    } catch {
      /* try next */
    }
  }
  return {
    ok: false,
    message: "清除失败：当前 MCP 版本可能不支持 DELETE /api/v1/login/cookies。可手动删除 E:\\tools\\xiaohongshu-mcp\\data 下 cookies 相关文件后重启 MCP。",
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
  noteType: XhsNoteType;
  author?: string;
  coverUrl?: string;
}

function num(v: unknown): number {
  if (typeof v === "number") return v;
  if (typeof v === "string") return parseInt(v.replace(/\D/g, ""), 10) || 0;
  return 0;
}

function finalizeNote(
  partial: Omit<XhsSearchNote, "noteType" | "url"> & {
    noteType?: XhsNoteType;
    url?: string;
  },
  raw: Record<string, unknown>
): XhsSearchNote {
  const noteId = String(partial.noteId ?? "").trim();
  const noteType = partial.noteType ?? parseXhsNoteType(raw);
  const url = buildXhsNoteUrl(noteId, partial.url);
  const user = (raw.user ?? raw.author ?? raw.noteCard) as
    | Record<string, unknown>
    | undefined;
  const noteCard = raw.noteCard as Record<string, unknown> | undefined;
  const author =
    String(
      partial.author ??
        user?.nickname ??
        user?.nick_name ??
        raw.nickname ??
        ""
    ).trim() || undefined;
  const coverRaw = noteCard?.cover;
  let coverUrl: string | undefined;
  if (coverRaw && typeof coverRaw === "object") {
    const c = coverRaw as Record<string, unknown>;
    coverUrl =
      String(c.url ?? c.url_default ?? c.urlDefault ?? "").trim() || undefined;
  } else {
    coverUrl =
      String(noteCard?.coverUrl ?? raw.cover ?? "").trim() || undefined;
  }

  return {
    ...partial,
    noteId: noteId || undefined,
    noteType,
    url,
    author,
    coverUrl,
  };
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

  return finalizeNote(
    {
      title: title || desc.slice(0, 40),
      desc,
      likes: num(raw.liked_count ?? interact?.liked_count ?? raw.likes),
      collects: num(raw.collected_count ?? interact?.collected_count ?? raw.collects),
      comments: num(raw.comment_count ?? interact?.comment_count ?? raw.comments),
      noteId: String(raw.note_id ?? raw.id ?? ""),
      url: String(raw.url ?? raw.note_url ?? raw.share_url ?? ""),
    },
    raw
  );
}

function normalizeFeedItem(raw: Record<string, unknown>): XhsSearchNote | null {
  const noteCard = raw.noteCard as Record<string, unknown> | undefined;
  if (noteCard && typeof noteCard === "object") {
    const title = String(
      noteCard.displayTitle ?? noteCard.title ?? raw.title ?? ""
    ).trim();
    const desc = String(
      noteCard.desc ?? noteCard.description ?? raw.desc ?? ""
    ).trim();
    const interact = (noteCard.interactInfo ??
      noteCard.interact_info) as Record<string, unknown> | undefined;
    if (!title && !desc) return null;
    return finalizeNote(
      {
        title: title || desc.slice(0, 40),
        desc,
        likes: num(interact?.likedCount ?? interact?.liked_count ?? raw.likes),
        collects: num(
          interact?.collectedCount ?? interact?.collected_count ?? raw.collects
        ),
        comments: num(
          interact?.commentCount ?? interact?.comment_count ?? raw.comments
        ),
        noteId: String(raw.id ?? raw.note_id ?? noteCard.id ?? ""),
        url: String(raw.url ?? raw.note_url ?? raw.xsec_link ?? ""),
      },
      raw
    );
  }
  return normalizeItem(raw);
}

function extractList(payload: unknown): Record<string, unknown>[] {
  if (!payload || typeof payload !== "object") return [];
  const o = payload as Record<string, unknown>;
  const data =
    o.data && typeof o.data === "object"
      ? (o.data as Record<string, unknown>)
      : undefined;
  const candidates = [
    o.items,
    o.feeds,
    o.notes,
    data?.feeds,
    data?.items,
    data?.notes,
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
  const encoded = encodeURIComponent(input.keyword);
  const endpoints = [
    {
      method: "GET" as const,
      url: `${base}/api/v1/feeds/search?keyword=${encoded}`,
    },
    {
      method: "POST" as const,
      url: `${base}/api/v1/feeds/search`,
      body: {
        keyword: input.keyword,
        filters: {
          sort_by: "最多收藏",
          note_type: "不限",
          publish_time: "不限",
          search_scope: "不限",
          location: "不限",
        },
      },
    },
    {
      method: "POST" as const,
      url: `${base}/api/v1/feeds/search`,
      body: { keyword: input.keyword },
    },
  ];

  const errors: string[] = [];
  const SEARCH_TIMEOUT_MS = 18_000;
  let timedOut = false;

  for (const ep of endpoints) {
    if (timedOut && ep.method === "POST") continue;
    try {
      const res = await fetchWithTimeout(
        ep.url,
        {
          method: ep.method,
          headers: { "Content-Type": "application/json" },
          body: ep.method === "POST" ? JSON.stringify(ep.body ?? {}) : undefined,
        },
        SEARCH_TIMEOUT_MS
      );
      if (!res.ok) {
        errors.push(`${ep.url} → ${res.status}`);
        continue;
      }
      const data = await res.json();
      const root = data as Record<string, unknown>;
      if (root.success === false) {
        errors.push(
          `${ep.url} → ${String(root.message ?? root.error ?? "success=false")}`
        );
        continue;
      }
      const list = extractList(data);
      const notes = list
        .map((item) => normalizeFeedItem(item))
        .filter((n): n is XhsSearchNote => n !== null)
        .sort(
          (a, b) =>
            b.collects + b.likes * 0.5 - (a.collects + a.likes * 0.5)
        )
        .slice(0, limit);

      if (notes.length > 0) {
        return { notes, source: ep.url };
      }
      errors.push(`${ep.url} → 200 but 0 notes`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      errors.push(`${ep.url} → ${msg}`);
      if (msg.includes("请求超时")) timedOut = true;
    }
  }

  return {
    notes: [],
    source: "none",
    warning:
      "未能从小红书 MCP 拉到搜索结果。请确认已登录且 MCP 为新版（支持 /api/v1/feeds/search）。将仅基于 AI 关键词做结构建议。详情: " +
      errors.slice(0, 3).join("; "),
  };
}

/** 拉取单条笔记详情（正文更长、类型更准确；失败则静默跳过） */
export async function enrichXhsNoteDetail(input: {
  mcpUrl: string;
  note: XhsSearchNote;
}): Promise<XhsSearchNote> {
  const base = input.mcpUrl.replace(/\/$/, "");
  const noteId = input.note.noteId?.trim();
  if (!noteId) return input.note;

  const endpoints: Array<{ method: "GET" | "POST"; url: string; body?: object }> = [
    {
      method: "POST",
      url: `${base}/api/v1/feeds/detail`,
      body: { feed_id: noteId, note_id: noteId },
    },
    {
      method: "GET",
      url: `${base}/api/v1/feeds/detail?feed_id=${encodeURIComponent(noteId)}`,
    },
    {
      method: "POST",
      url: `${base}/api/v1/feeds/get`,
      body: { feed_id: noteId },
    },
  ];

  for (const ep of endpoints) {
    try {
      const res = await fetchWithTimeout(
        ep.url,
        {
          method: ep.method,
          headers: { "Content-Type": "application/json" },
          body: ep.method === "POST" ? JSON.stringify(ep.body ?? {}) : undefined,
        },
        25_000
      );
      if (!res.ok) continue;
      const data = await res.json();
      const list = extractList(data);
      const root =
        data && typeof data === "object"
          ? ((data as Record<string, unknown>).data as Record<string, unknown>) ??
            (data as Record<string, unknown>)
          : undefined;
      const raw =
        (list[0] as Record<string, unknown> | undefined) ??
        (root?.feed as Record<string, unknown>) ??
        (root?.note as Record<string, unknown>) ??
        root;
      if (!raw || typeof raw !== "object") continue;
      const enriched = normalizeFeedItem(raw as Record<string, unknown>);
      if (!enriched) continue;
      return {
        ...input.note,
        ...enriched,
        title: enriched.title || input.note.title,
        desc: enriched.desc.length > input.note.desc.length ? enriched.desc : input.note.desc,
        noteType: enriched.noteType !== "unknown" ? enriched.noteType : input.note.noteType,
        url: enriched.url || input.note.url,
      };
    } catch {
      /* next */
    }
  }
  return input.note;
}
