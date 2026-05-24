import { fetchWithTimeout } from "../fetch-timeout.js";

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** 调研完成后清除 MCP 登录态（删除 cookies，需小号重新扫码） */
export async function logoutXhsMcp(mcpUrl: string): Promise<{
  ok: boolean;
  message: string;
}> {
  const base = mcpUrl.replace(/\/$/, "");
  const paths = [
    "/api/v1/login/cookies",
    "/api/login/cookies",
    "/api/v1/logout",
    "/api/logout",
  ];

  const errors: string[] = [];
  for (const p of paths) {
    try {
      const res = await fetchWithTimeout(
        `${base}${p}`,
        { method: "DELETE" },
        8_000
      );
      if (res.ok) {
        return {
          ok: true,
          message: "已请求 MCP 清除登录 cookies（下次需重新扫码）",
        };
      }
      errors.push(`${p} → HTTP ${res.status}`);
    } catch (e) {
      errors.push(
        `${p} → ${e instanceof Error ? e.message : String(e)}`
      );
    }
  }

  return {
    ok: false,
    message:
      "未能自动清除 MCP 登录态，请在小红书 MCP 控制台手动退出或删除 cookies。详情: " +
      errors.slice(0, 2).join("; "),
  };
}

export async function searchKeywordsWithSafety(input: {
  mcpUrl: string;
  keywords: string[];
  limitPerKeyword?: number;
  delayMs?: number;
  maxKeywords?: number;
  logoutAfter?: boolean;
  searchFn: (
    keyword: string
  ) => Promise<{ notes: unknown[]; warning?: string; source?: string }>;
}): Promise<{
  samples: Array<{
    keyword: string;
    notes: unknown[];
    searchWarning?: string;
  }>;
  sessionEnd?: { ok: boolean; message: string };
  batchesCompleted?: number;
}> {
  return searchKeywordsInBatches({
    mcpUrl: input.mcpUrl,
    keywords: input.keywords.slice(0, input.maxKeywords ?? input.keywords.length),
    batchSize: input.maxKeywords ?? 3,
    delayWithinBatchMs: input.delayMs ?? 12_000,
    batchPauseMs: 0,
    logoutAfter: input.logoutAfter,
    searchFn: input.searchFn,
  });
}

/** 分批搜索全部关键词：每批 batchSize 个，批间暂停 batchPauseMs */
export async function searchKeywordsInBatches(input: {
  mcpUrl: string;
  keywords: string[];
  batchSize: number;
  delayWithinBatchMs: number;
  batchPauseMs: number;
  logoutAfter?: boolean;
  searchFn: (
    keyword: string
  ) => Promise<{ notes: unknown[]; warning?: string; source?: string }>;
}): Promise<{
  samples: Array<{
    keyword: string;
    notes: unknown[];
    searchWarning?: string;
  }>;
  sessionEnd?: { ok: boolean; message: string };
  batchesCompleted: number;
}> {
  const batchSize = Math.max(1, input.batchSize);
  const delayWithin = Math.max(input.delayWithinBatchMs ?? 12_000, 8_000);
  const batchPause = Math.max(input.batchPauseMs ?? 45_000, 15_000);
  const keywords = input.keywords.filter(Boolean);
  const samples: Array<{
    keyword: string;
    notes: unknown[];
    searchWarning?: string;
  }> = [];

  let batchesCompleted = 0;

  for (let i = 0; i < keywords.length; i++) {
    if (i > 0) {
      if (i % batchSize === 0) {
        batchesCompleted++;
        await sleep(batchPause);
      } else {
        await sleep(delayWithin);
      }
    }

    const kw = keywords[i];
    const { notes, warning } = await input.searchFn(kw);
    const batchNum = Math.floor(i / batchSize) + 1;
    samples.push({
      keyword: kw,
      notes,
      searchWarning:
        warning ??
        (i > 0 && i % batchSize === 0
          ? `第 ${batchNum} 批开始（批间等待 ${Math.round(batchPause / 1000)}s）`
          : i > 0
            ? `距上一词等待 ${Math.round(delayWithin / 1000)}s`
            : undefined),
    });
  }

  if (keywords.length > 0) {
    batchesCompleted = Math.ceil(keywords.length / batchSize);
  }

  let sessionEnd: { ok: boolean; message: string } | undefined;
  if (input.logoutAfter) {
    await sleep(2_000);
    const hasNotes = samples.some((s) => s.notes.length > 0);
    if (hasNotes) {
      sessionEnd = await logoutXhsMcp(input.mcpUrl);
    } else {
      sessionEnd = {
        ok: false,
        message: "未获取到样本，已跳过清除登录态，便于排查后重试。",
      };
    }
  }

  return { samples, sessionEnd, batchesCompleted };
}

export { sleep };
