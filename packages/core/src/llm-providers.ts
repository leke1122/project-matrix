/** OpenAI 兼容 /chat/completions 的主流服务商预设 */
export interface LlmProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  defaultModel: string;
  models: { id: string; label: string }[];
  /** API Key 输入框占位提示 */
  keyPlaceholder?: string;
}

export const LLM_PROVIDER_PRESETS: LlmProviderPreset[] = [
  {
    id: "deepseek",
    name: "DeepSeek",
    baseUrl: "https://api.deepseek.com/v1",
    defaultModel: "deepseek-chat",
    models: [
      { id: "deepseek-chat", label: "deepseek-chat（对话）" },
      { id: "deepseek-reasoner", label: "deepseek-reasoner（推理）" },
    ],
    keyPlaceholder: "sk-...（DeepSeek 控制台）",
  },
  {
    id: "zhipu",
    name: "智谱 AI",
    baseUrl: "https://open.bigmodel.cn/api/paas/v4",
    defaultModel: "glm-4-flash",
    models: [
      { id: "glm-4-flash", label: "glm-4-flash" },
      { id: "glm-4-plus", label: "glm-4-plus" },
      { id: "glm-4-air", label: "glm-4-air" },
    ],
    keyPlaceholder: "智谱 API Key",
  },
  {
    id: "qwen",
    name: "通义千问",
    baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    defaultModel: "qwen-plus",
    models: [
      { id: "qwen-turbo", label: "qwen-turbo" },
      { id: "qwen-plus", label: "qwen-plus" },
      { id: "qwen-max", label: "qwen-max" },
    ],
    keyPlaceholder: "DashScope API Key",
  },
  {
    id: "moonshot",
    name: "Moonshot / Kimi",
    baseUrl: "https://api.moonshot.cn/v1",
    defaultModel: "moonshot-v1-8k",
    models: [
      { id: "moonshot-v1-8k", label: "moonshot-v1-8k" },
      { id: "moonshot-v1-32k", label: "moonshot-v1-32k" },
      { id: "moonshot-v1-128k", label: "moonshot-v1-128k" },
    ],
    keyPlaceholder: "Moonshot API Key",
  },
  {
    id: "openai",
    name: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    models: [
      { id: "gpt-4o-mini", label: "gpt-4o-mini" },
      { id: "gpt-4o", label: "gpt-4o" },
      { id: "gpt-4.1-mini", label: "gpt-4.1-mini" },
    ],
    keyPlaceholder: "sk-...",
  },
  {
    id: "siliconflow",
    name: "硅基流动",
    baseUrl: "https://api.siliconflow.cn/v1",
    defaultModel: "deepseek-ai/DeepSeek-V3",
    models: [
      {
        id: "deepseek-ai/DeepSeek-V3",
        label: "DeepSeek-V3",
      },
      {
        id: "Qwen/Qwen2.5-72B-Instruct",
        label: "Qwen2.5-72B",
      },
      {
        id: "Pro/deepseek-ai/DeepSeek-R1",
        label: "DeepSeek-R1",
      },
    ],
    keyPlaceholder: "硅基流动 API Key",
  },
  {
    id: "yi",
    name: "零一万物",
    baseUrl: "https://api.lingyiwanwu.com/v1",
    defaultModel: "yi-lightning",
    models: [
      { id: "yi-lightning", label: "yi-lightning" },
      { id: "yi-medium", label: "yi-medium" },
    ],
    keyPlaceholder: "零一 API Key",
  },
  {
    id: "custom",
    name: "自定义（手动填地址）",
    baseUrl: "",
    defaultModel: "",
    models: [],
    keyPlaceholder: "sk-... 或服务商提供的 Key",
  },
];

export function getLlmProviderPreset(id: string): LlmProviderPreset | undefined {
  return LLM_PROVIDER_PRESETS.find((p) => p.id === id);
}

export function detectLlmProviderId(baseUrl: string): string {
  const normalized = baseUrl.trim().replace(/\/$/, "").toLowerCase();
  if (!normalized) return "deepseek";

  for (const p of LLM_PROVIDER_PRESETS) {
    if (p.id === "custom") continue;
    if (normalized === p.baseUrl.toLowerCase()) return p.id;
  }
  return "custom";
}

export function applyLlmProviderPreset(
  providerId: string,
  currentModel?: string
): { baseUrl: string; model: string; provider: string } {
  const preset = getLlmProviderPreset(providerId);
  if (!preset || preset.id === "custom") {
    return {
      provider: "custom",
      baseUrl: "",
      model: currentModel?.trim() ?? "",
    };
  }

  const model =
    currentModel &&
    preset.models.some((m) => m.id === currentModel)
      ? currentModel
      : preset.defaultModel;

  return {
    provider: preset.id,
    baseUrl: preset.baseUrl,
    model,
  };
}
