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
}> {
  const delay = Math.max(input.delayMs ?? 8_000, 3_000);
  const maxKw = Math.min(input.maxKeywords ?? 4, input.keywords.length);
  const keywords = input.keywords.slice(0, maxKw);
  const samples: Array<{
    keyword: string;
    notes: unknown[];
    searchWarning?: string;
  }> = [];

  for (let i = 0; i < keywords.length; i++) {
    const kw = keywords[i];
    if (i > 0) {
      await sleep(delay);
    }
    const { notes, warning } = await input.searchFn(kw);
    samples.push({
      keyword: kw,
      notes,
      searchWarning:
        warning ??
        (i === 0 ? undefined : `距上一词等待 ${Math.round(delay / 1000)}s 后搜索`),
    });
  }

  let sessionEnd: { ok: boolean; message: string } | undefined;
  if (input.logoutAfter) {
    await sleep(2_000);
    sessionEnd = await logoutXhsMcp(input.mcpUrl);
  }

  return { samples, sessionEnd };
}

export { sleep };
