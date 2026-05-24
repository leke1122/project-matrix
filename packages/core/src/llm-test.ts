import { applyLlmProviderPreset } from "./llm-providers.js";
import { resolveLlmConfig } from "./llm.js";
import type { MatrixConfig } from "./config.js";

export interface LlmSelfTestInput {
  apiKey: string;
  baseUrl: string;
  model: string;
  provider?: string;
}

export interface LlmSelfTestResult {
  ok: boolean;
  summary: string;
  connection: {
    ok: boolean;
    latencyMs: number;
    httpStatus?: number;
    reply?: string;
    error?: string;
    hint?: string;
  };
  balance: {
    status: "ok" | "warning" | "unavailable" | "error";
    message: string;
    currency?: string;
    totalBalance?: string;
  };
  usage?: {
    promptTokens?: number;
    completionTokens?: number;
    totalTokens?: number;
  };
}

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/$/, "");
}

function balanceErrorHint(message: string, status?: number): string | undefined {
  const m = message.toLowerCase();
  if (
    status === 402 ||
    /insufficient|quota|balance|余额|欠费|exceeded|额度|recharge|top.?up/.test(m)
  ) {
    return "疑似余额或额度不足，请到服务商控制台充值后再试";
  }
  if (status === 401 || /invalid.*key|unauthorized|authentication/.test(m)) {
    return "API Key 无效或未授权，请检查是否复制完整";
  }
  if (status === 404 || /model.*not found|does not exist/.test(m)) {
    return "模型名称不正确，请在下拉框中换一个模型重试";
  }
  if (status === 429) {
    return "请求过于频繁，稍后再试";
  }
  return undefined;
}

async function fetchJson(
  url: string,
  init: RequestInit
): Promise<{ ok: boolean; status: number; data: unknown; text: string }> {
  const res = await fetch(url, init);
  const text = await res.text();
  let data: unknown = {};
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    data = { raw: text.slice(0, 500) };
  }
  return { ok: res.ok, status: res.status, data, text };
}

async function testChatConnection(input: LlmSelfTestInput): Promise<{
  ok: boolean;
  latencyMs: number;
  httpStatus?: number;
  reply?: string;
  error?: string;
  hint?: string;
  usage?: LlmSelfTestResult["usage"];
}> {
  const baseUrl = normalizeBaseUrl(input.baseUrl);
  const start = Date.now();

  const { ok, status, data } = await fetchJson(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${input.apiKey}`,
    },
    body: JSON.stringify({
      model: input.model,
      max_tokens: 16,
      temperature: 0,
      messages: [{ role: "user", content: "请只回复两个字母：OK" }],
    }),
  });

  const latencyMs = Date.now() - start;
  const body = data as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string; code?: string };
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      total_tokens?: number;
    };
  };

  if (!ok) {
    const errMsg =
      body.error?.message ?? `HTTP ${status}`;
    return {
      ok: false,
      latencyMs,
      httpStatus: status,
      error: errMsg,
      hint: balanceErrorHint(errMsg, status),
    };
  }

  const reply = body.choices?.[0]?.message?.content?.trim();
  return {
    ok: Boolean(reply),
    latencyMs,
    httpStatus: status,
    reply: reply?.slice(0, 80),
    error: reply ? undefined : "接口返回成功但无文本内容",
    usage: body.usage
      ? {
          promptTokens: body.usage.prompt_tokens,
          completionTokens: body.usage.completion_tokens,
          totalTokens: body.usage.total_tokens,
        }
      : undefined,
  };
}

async function queryDeepSeekBalance(apiKey: string): Promise<LlmSelfTestResult["balance"]> {
  const { ok, status, data } = await fetchJson(
    "https://api.deepseek.com/user/balance",
    {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
    }
  );

  if (!ok) {
    const err = data as { error?: { message?: string } };
    return {
      status: "error",
      message: err.error?.message ?? `余额查询失败 HTTP ${status}`,
    };
  }

  const body = data as {
    is_available?: boolean;
    balance_infos?: {
      currency?: string;
      total_balance?: string;
      granted_balance?: string;
      topped_up_balance?: string;
    }[];
  };

  const info = body.balance_infos?.[0];
  const total = info?.total_balance ?? "—";
  const currency = info?.currency ?? "CNY";
  const available = body.is_available !== false;

  return {
    status: available ? "ok" : "warning",
    message: available
      ? `账户可用，余额约 ${total} ${currency}`
      : `账户状态异常，余额约 ${total} ${currency}`,
    currency,
    totalBalance: total,
  };
}

async function querySiliconflowBalance(apiKey: string): Promise<LlmSelfTestResult["balance"]> {
  const { ok, status, data } = await fetchJson(
    "https://api.siliconflow.cn/v1/user/info",
    {
      method: "GET",
      headers: { Authorization: `Bearer ${apiKey}` },
    }
  );

  if (!ok) {
    return {
      status: "unavailable",
      message: `硅基流动余额接口未返回（HTTP ${status}），请以对话测试为准`,
    };
  }

  const body = data as {
    data?: { balance?: string | number; name?: string };
    balance?: string | number;
  };
  const balance = body.data?.balance ?? body.balance;
  if (balance === undefined || balance === null) {
    return {
      status: "unavailable",
      message: "已连通账户，余额字段需登录硅基流动控制台查看",
    };
  }

  return {
    status: "ok",
    message: `账户余额约 ${balance}`,
    totalBalance: String(balance),
  };
}

async function queryModelsReachable(
  baseUrl: string,
  apiKey: string
): Promise<boolean> {
  const { ok } = await fetchJson(`${normalizeBaseUrl(baseUrl)}/models`, {
    method: "GET",
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  return ok;
}

async function queryProviderBalance(
  input: LlmSelfTestInput
): Promise<LlmSelfTestResult["balance"]> {
  const provider = input.provider ?? "";

  if (provider === "deepseek") {
    return queryDeepSeekBalance(input.apiKey);
  }
  if (provider === "siliconflow") {
    return querySiliconflowBalance(input.apiKey);
  }

  const consoleHints: Record<string, string> = {
    zhipu: "open.bigmodel.cn 控制台",
    qwen: "阿里云百炼 / DashScope 控制台",
    moonshot: "platform.moonshot.cn 控制台",
    openai: "platform.openai.com 账单页",
    yi: "零一万物控制台",
    custom: "对应服务商控制台",
  };

  const hint = consoleHints[provider] ?? "服务商控制台";

  try {
    const modelsOk = await queryModelsReachable(input.baseUrl, input.apiKey);
    if (modelsOk) {
      return {
        status: "unavailable",
        message: `该服务商未开放标准余额 API，Key 已通过 /models 校验；余额请在${hint}查看`,
      };
    }
  } catch {
    /* ignore */
  }

  return {
    status: "unavailable",
    message: `暂不支持自动查余额，请在${hint}查看；以对话测试结果为准`,
  };
}

export function resolveSelfTestLlmInput(input: {
  apiKey: string;
  provider?: string;
  baseUrl?: string;
  model?: string;
  fallbackBaseUrl?: string;
  fallbackModel?: string;
}): LlmSelfTestInput {
  const provider = input.provider?.trim();
  let baseUrl = input.baseUrl?.trim() ?? "";
  let model = input.model?.trim() ?? "";

  if (provider && provider !== "custom") {
    const applied = applyLlmProviderPreset(provider, model);
    baseUrl = applied.baseUrl;
    model = applied.model;
  }

  if (!baseUrl) baseUrl = input.fallbackBaseUrl ?? "";
  if (!model) model = input.fallbackModel ?? "";

  return {
    apiKey: input.apiKey.trim(),
    baseUrl: normalizeBaseUrl(baseUrl),
    model,
    provider,
  };
}

export async function runLlmSelfTest(
  input: LlmSelfTestInput
): Promise<LlmSelfTestResult> {
  if (!input.apiKey) {
    return {
      ok: false,
      summary: "未提供 API Key",
      connection: {
        ok: false,
        latencyMs: 0,
        error: "API Key 为空",
        hint: "请填写 Key，或先保存配置后留空 Key 再自检",
      },
      balance: { status: "error", message: "未检测" },
    };
  }
  if (!input.baseUrl || !input.model) {
    return {
      ok: false,
      summary: "接口地址或模型未填写",
      connection: {
        ok: false,
        latencyMs: 0,
        error: "缺少 baseUrl 或 model",
        hint: "请选择服务商并选择模型",
      },
      balance: { status: "error", message: "未检测" },
    };
  }

  const connection = await testChatConnection(input);
  let balance: LlmSelfTestResult["balance"];

  if (connection.ok) {
    balance = await queryProviderBalance(input);
    if (balance.status === "warning") {
      /* keep */
    } else if (balance.status === "error" && connection.ok) {
      balance = {
        status: "unavailable",
        message: `${balance.message}（对话测试已通过）`,
      };
    }
  } else {
    const hint = connection.hint ?? "";
    if (hint.includes("余额") || hint.includes("额度")) {
      balance = { status: "error", message: hint };
    } else {
      balance = await queryProviderBalance(input).catch(() => ({
        status: "unavailable" as const,
        message: "连接失败，未能查询余额",
      }));
      if (connection.hint?.includes("余额")) {
        balance = { status: "error", message: connection.hint };
      }
    }
  }

  const usageNote = connection.usage?.totalTokens
    ? `本次测试消耗约 ${connection.usage.totalTokens} tokens`
    : "";

  let summary: string;
  if (connection.ok && balance.status === "ok") {
    summary = `自检通过：模型可用，${balance.message}${usageNote ? `；${usageNote}` : ""}`;
  } else if (connection.ok) {
    summary = `模型对话正常（${connection.latencyMs}ms）。${balance.message}${usageNote ? `；${usageNote}` : ""}`;
  } else {
    summary = `自检未通过：${connection.error ?? "连接失败"}${connection.hint ? `（${connection.hint}）` : ""}`;
  }

  return {
    ok: connection.ok,
    summary,
    connection,
    balance,
    usage: connection.usage,
  };
}

/** 调研/生成前：用已保存配置做一次轻量对话自检 */
export async function preflightLlmFromConfig(
  config: MatrixConfig
): Promise<LlmSelfTestResult> {
  const llm = resolveLlmConfig(config);
  if (!llm.enabled) {
    return {
      ok: false,
      summary: "未配置 API Key，请先在控制台「API 设置」中保存",
      connection: {
        ok: false,
        latencyMs: 0,
        error: "API Key 为空",
        hint: "填写 Key 并保存后再调研",
      },
      balance: { status: "error", message: "未检测" },
    };
  }

  return runLlmSelfTest(
    resolveSelfTestLlmInput({
      apiKey: llm.apiKey,
      provider: config.llm.provider?.trim(),
      baseUrl: llm.baseUrl,
      model: llm.model,
      fallbackBaseUrl: llm.baseUrl,
      fallbackModel: llm.model,
    })
  );
}
