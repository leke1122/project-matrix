import type { MatrixConfig } from "./config.js";
import { fetchWithTimeout } from "./fetch-timeout.js";

export interface LlmConfig {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export function resolveLlmConfig(
  config: MatrixConfig,
  env: NodeJS.ProcessEnv = process.env
): LlmConfig {
  const llm = config.llm ?? {};
  const apiKey =
    env.MATRIX_LLM_API_KEY?.trim() ||
    llm.apiKey?.trim() ||
    env.OPENAI_API_KEY?.trim() ||
    "";
  return {
    enabled: llm.enabled !== false && apiKey.length > 0,
    baseUrl: (
      env.MATRIX_LLM_BASE_URL?.trim() ||
      llm.baseUrl?.trim() ||
      "https://api.openai.com/v1"
    ).replace(/\/$/, ""),
    apiKey,
    model:
      env.MATRIX_LLM_MODEL?.trim() ||
      llm.model?.trim() ||
      "gpt-4o-mini",
  };
}

function extractJsonFromText(text: string): unknown {
  const trimmed = text.trim();
  try {
    return JSON.parse(trimmed);
  } catch {
    const match = trimmed.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error("AI 返回内容不是合法 JSON，请换模型或重试");
  }
}

async function chatCompletionText(
  llm: LlmConfig,
  input: { system: string; user: string; temperature?: number },
  useJsonMode: boolean
): Promise<string> {
  const body: Record<string, unknown> = {
    model: llm.model,
    temperature: input.temperature ?? 0.4,
    messages: [
      { role: "system", content: input.system },
      { role: "user", content: input.user },
    ],
  };
  if (useJsonMode) {
    body.response_format = { type: "json_object" };
  }

  const res = await fetchWithTimeout(
    `${llm.baseUrl}/chat/completions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${llm.apiKey}`,
      },
      body: JSON.stringify(body),
    },
    180_000
  );

  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    error?: { message?: string };
  };

  if (!res.ok) {
    throw new Error(data.error?.message ?? `LLM HTTP ${res.status}`);
  }

  const text = data.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error("LLM 返回为空");
  return text;
}

export async function chatJson<T>(input: {
  llm: LlmConfig;
  system: string;
  user: string;
  temperature?: number;
}): Promise<T> {
  if (!input.llm.enabled) {
    throw new Error(
      "未配置 AI API。请在 project-matrix.config.json 的 llm.apiKey 或环境变量 MATRIX_LLM_API_KEY 中填写（支持 OpenAI 兼容接口）。"
    );
  }

  const system = `${input.system}\n只输出一个 JSON 对象，不要 Markdown 代码块。`;

  try {
    const text = await chatCompletionText(input.llm, { ...input, system }, true);
    return extractJsonFromText(text) as T;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const jsonModeUnsupported =
      /json|response_format|不支持|not support|invalid.*format/i.test(msg);
    if (!jsonModeUnsupported) throw e;
    const text = await chatCompletionText(input.llm, { ...input, system }, false);
    return extractJsonFromText(text) as T;
  }
}
