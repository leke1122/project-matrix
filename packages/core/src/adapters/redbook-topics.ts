import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export interface RedbookTopicHit {
  name: string;
  /** 浏览量/讨论量等（若有） */
  metric?: string;
}

export interface RedbookTopicValidationItem {
  keyword: string;
  ok: boolean;
  topics: RedbookTopicHit[];
  latencyMs: number;
  error?: string;
}

export interface RedbookTopicValidationResult {
  available: boolean;
  skippedReason?: string;
  items: RedbookTopicValidationItem[];
}

let redbookProbeCache: { at: number; ok: boolean } | null = null;
const PROBE_TTL_MS = 5 * 60_000;

async function probeRedbookCli(): Promise<boolean> {
  if (redbookProbeCache && Date.now() - redbookProbeCache.at < PROBE_TTL_MS) {
    return redbookProbeCache.ok;
  }
  try {
    if (process.platform === "win32") {
      await execFileAsync("where", ["redbook"], {
        timeout: 3_000,
        windowsHide: true,
      });
    } else {
      await execFileAsync("which", ["redbook"], { timeout: 3_000 });
    }
    redbookProbeCache = { at: Date.now(), ok: true };
    return true;
  } catch {
    redbookProbeCache = { at: Date.now(), ok: false };
    return false;
  }
}

function parseTopicsPayload(stdout: string): RedbookTopicHit[] {
  const trimmed = stdout.trim();
  if (!trimmed) return [];
  let data: unknown;
  try {
    data = JSON.parse(trimmed);
  } catch {
    const jsonMatch = trimmed.match(/\{[\s\S]*\}|\[[\s\S]*\]/);
    if (!jsonMatch) return [];
    data = JSON.parse(jsonMatch[0]);
  }

  const root = data as Record<string, unknown>;
  const list =
    (Array.isArray(data) ? data : null) ??
    root.topics ??
    root.items ??
    (root.data as Record<string, unknown> | undefined)?.topics ??
    (root.data as Record<string, unknown> | undefined)?.items ??
    [];

  if (!Array.isArray(list)) return [];

  return list
    .slice(0, 10)
    .map((item) => {
      if (typeof item === "string") {
        return { name: item.trim() };
      }
      if (!item || typeof item !== "object") return null;
      const o = item as Record<string, unknown>;
      const name = String(
        o.name ?? o.title ?? o.topic ?? o.tag ?? o.keyword ?? ""
      ).trim();
      if (!name) return null;
      const metricRaw =
        o.view_count ??
        o.viewCount ??
        o.discuss_count ??
        o.note_count ??
        o.count;
      const metric =
        metricRaw !== undefined && metricRaw !== null
          ? String(metricRaw)
          : undefined;
      return { name, metric };
    })
    .filter((x): x is RedbookTopicHit => x !== null);
}

async function fetchTopicsForKeyword(
  keyword: string,
  timeoutMs: number
): Promise<RedbookTopicValidationItem> {
  const start = Date.now();
  try {
    const { stdout } = await execFileAsync(
      "redbook",
      ["topics", keyword, "--json"],
      {
        timeout: timeoutMs,
        windowsHide: true,
        maxBuffer: 2 * 1024 * 1024,
      }
    );
    const topics = parseTopicsPayload(stdout);
    return {
      keyword,
      ok: topics.length > 0,
      topics,
      latencyMs: Date.now() - start,
      error: topics.length === 0 ? "未返回话题（可能未登录 redbook 或无结果）" : undefined,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      keyword,
      ok: false,
      topics: [],
      latencyMs: Date.now() - start,
      error: msg.slice(0, 200),
    };
  }
}

/** 用 redbook CLI 校验少量 aiTraffic 词对应的小红书话题（与 MCP 搜词并行，控制总耗时） */
export async function validateRedbookTopics(input: {
  keywords: string[];
  enabled?: boolean;
  maxKeywords?: number;
  timeoutPerKeywordMs?: number;
  totalBudgetMs?: number;
}): Promise<RedbookTopicValidationResult> {
  if (input.enabled === false) {
    return {
      available: false,
      skippedReason: "已在配置中关闭 redbook 话题校验",
      items: [],
    };
  }

  const available = await probeRedbookCli();
  if (!available) {
    return {
      available: false,
      skippedReason:
        "未检测到 redbook CLI（npm i -g @lucasygu/redbook）。跳过话题校验，不影响调研。",
      items: [],
    };
  }

  const maxKw = Math.max(0, input.maxKeywords ?? 2);
  const terms = [...new Set(input.keywords.map((k) => k.trim()).filter(Boolean))].slice(
    0,
    maxKw
  );
  if (terms.length === 0) {
    return { available: true, items: [] };
  }

  const perTimeout = Math.min(input.timeoutPerKeywordMs ?? 12_000, 20_000);
  const budget = Math.min(input.totalBudgetMs ?? 22_000, 35_000);
  const started = Date.now();

  const runOne = async (keyword: string): Promise<RedbookTopicValidationItem> => {
    const remain = Math.max(3_000, budget - (Date.now() - started));
    if (remain <= 0) {
      return {
        keyword,
        ok: false,
        topics: [],
        latencyMs: 0,
        error: "已达话题校验总时间上限，后续跳过",
      };
    }
    return fetchTopicsForKeyword(keyword, Math.min(perTimeout, remain));
  };

  const items = await Promise.all(terms.map((keyword) => runOne(keyword)));

  return { available: true, items };
}
