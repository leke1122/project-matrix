import {
  probeRedbookCliInstalled,
  runRedbookCli,
} from "./redbook-cli.js";

export interface RedbookViralEnrichment {
  available: boolean;
  skippedReason?: string;
  items: Array<{
    url: string;
    command: string;
    output: string;
  }>;
}

/**
 * 对 Top 对标笔记调用 lucasygu/redbook 的 analyze-viral / viral-template（若已安装 CLI）
 * @see https://github.com/lucasygu/redbook
 */
export async function enrichNotesWithRedbookViral(input: {
  urls: string[];
  maxUrls?: number;
  /** viral-template 需要 1–3 篇 */
  tryViralTemplate?: boolean;
}): Promise<RedbookViralEnrichment> {
  const urls = [...new Set(input.urls.filter((u) => /xiaohongshu\.com|xhslink\.com/i.test(u)))].slice(
    0,
    input.maxUrls ?? 3
  );
  if (!urls.length) {
    return { available: false, skippedReason: "无小红书链接", items: [] };
  }
  if (!(await probeRedbookCliInstalled())) {
    return {
      available: false,
      skippedReason:
        "未安装 redbook CLI。可执行：npm i -g @lucasygu/redbook，用于爆款拆解与标题模板提取",
      items: [],
    };
  }

  const items: RedbookViralEnrichment["items"] = [];
  let cookieHint = "";

  if (input.tryViralTemplate && urls.length >= 1 && urls.length <= 3) {
    try {
      const out = await runRedbookCli(["viral-template", ...urls.slice(0, 3)]);
      items.push({
        url: urls.join(","),
        command: "viral-template",
        output: out.slice(0, 6000),
      });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/cookie|a1|login|chrome/i.test(msg)) cookieHint = msg.slice(0, 200);
      items.push({
        url: urls[0],
        command: "viral-template",
        output: `失败：${msg}`,
      });
    }
  }

  for (const url of urls) {
    if (items.some((i) => i.command === "viral-template" && !i.output.startsWith("失败"))) {
      break;
    }
    try {
      const out = await runRedbookCli(["analyze-viral", url], 75_000);
      items.push({ url, command: "analyze-viral", output: out.slice(0, 4000) });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/cookie|a1|login|chrome/i.test(msg)) cookieHint = msg.slice(0, 200);
      items.push({
        url,
        command: "analyze-viral",
        output: `失败：${msg}`,
      });
    }
  }

  const allFailed = items.every((i) => i.output.startsWith("失败"));
  if (allFailed && cookieHint) {
    return {
      available: false,
      skippedReason:
        "redbook 已安装但无法读取 Chrome 小红书 Cookie。请在 Chrome 登录 xiaohongshu.com 后重试，或关闭 Chrome 再跑调研；调研仍可用 xiaohongshu-mcp。",
      items,
    };
  }

  return { available: true, items };
}
