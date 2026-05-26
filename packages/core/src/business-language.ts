import type { ProductUnderstanding } from "./keyword-strategy.js";
import type { SellingPoint } from "./types.js";

const TECH_LINE =
  /^(\/api\/|GET\s|POST\s|PUT\s|DELETE\s|\/legal\/|\/admin\/|docker|npm\s|node_modules|\.env|localhost:\d{4}\/api)/i;

const DROP_LABELS = new Set([
  "docker",
  "环境变量",
  "本地开发",
  "路由说明",
  "技术栈",
  "文档",
  "GET /api/health",
  "/api/health",
]);

const ROUTE_LABELS: Record<string, string> = {
  "/reconciliation-plugin": "飞书多维表侧栏 · 对账主界面（字段映射、日期区间、生成结果）",
  "/admin/activation-codes": "激活码与配额管理（后台）",
  "/legal/privacy": "隐私政策页（发布素材一般不需要截）",
  "/legal/terms": "服务条款页（发布素材一般不需要截）",
};

/** 是否像开发文档/路由/API，不适合出现在自媒体报告 */
export function isTechnicalJargon(text: string): boolean {
  const s = text.trim();
  if (!s || s.length < 2) return true;
  if (TECH_LINE.test(s)) return true;
  if (/^\/[a-z0-9\-_/]+$/i.test(s) && !ROUTE_LABELS[s.toLowerCase()]) {
    if (/legal|admin|api|health|privacy|terms/i.test(s)) return true;
  }
  if (DROP_LABELS.has(s.toLowerCase()) || DROP_LABELS.has(s)) return true;
  if (/^\/api\//i.test(s)) return true;
  if (/package\.json|tsconfig|vite\.config|docker-compose/i.test(s)) return true;
  return false;
}

export function humanizeCapabilityLabel(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  const key = s.split(/\s/)[0]?.toLowerCase() ?? s.toLowerCase();
  if (ROUTE_LABELS[key]) return ROUTE_LABELS[key];
  if (ROUTE_LABELS[s]) return ROUTE_LABELS[s];
  if (isTechnicalJargon(s)) return null;
  if (s.startsWith("/") && s.length < 48) {
    if (/reconciliation|对账|plugin/i.test(s)) {
      return "飞书侧栏对账插件主界面";
    }
    if (/activation|激活/i.test(s)) return "激活码与试用配额";
    return null;
  }
  return s.slice(0, 80);
}

export function filterBusinessStrings(items: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    const h = humanizeCapabilityLabel(raw);
    if (!h) continue;
    const k = h.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(h);
  }
  return out.slice(0, 12);
}

export function sanitizeCapabilityHints(hints: string[]): string[] {
  return filterBusinessStrings(hints);
}

export function sanitizeProductUnderstanding(
  pu: ProductUnderstanding
): ProductUnderstanding {
  const pain = filterBusinessStrings(pu.corePainPoints);
  const scenarios = filterBusinessStrings(pu.useScenarios);
  const caps = filterBusinessStrings(pu.coreCapabilities);
  const tags = filterBusinessStrings(pu.domainTags).filter(
    (t) => !/^\/|api|docker|npm/i.test(t)
  );

  let oneLine = pu.oneLinePitch.trim();
  if (
    oneLine.length > 180 ||
    (/共 \d+ 个能力模块/.test(oneLine) || /\/api\//i.test(oneLine)) ||
    /\/reconciliation-plugin/.test(oneLine)
  ) {
    oneLine = oneLine
      .replace(/。共 \d+ 个能力模块[\s\S]*/g, "")
      .replace(/`[^`]+`/g, "")
      .trim();
  }

  return {
    ...pu,
    oneLinePitch: oneLine.slice(0, 200),
    corePainPoints:
      pain.length > 0
        ? pain
        : ["销售/采购对账靠 Excel 手工核对，易漏单、难追溯"],
    useScenarios:
      scenarios.length > 0
        ? scenarios
        : ["销售订单与收款流水对账", "采购订单与付款流水对账", "导出 Excel 给财务复核"],
    coreCapabilities:
      caps.length > 0
        ? caps
        : ["双模式对账", "字段映射", "日期区间筛选", "结果导出"],
    domainTags:
      tags.length > 0 ? tags : ["飞书", "多维表", "对账", "财务"],
    forbiddenTopics: [
      ...pu.forbiddenTopics,
      "API 路径",
      "Docker 部署",
      "环境变量配置",
    ].filter((v, i, a) => a.indexOf(v) === i),
  };
}

/** 从卖点 evidence 提取可展示的「业务模块」标题 */
export function businessModulesFromSellingPoint(sp: SellingPoint): string[] {
  const fromEvidence = filterBusinessStrings(sp.evidence);
  const fromTitle = humanizeCapabilityLabel(sp.title);
  const merged = [...(fromTitle ? [fromTitle] : []), ...fromEvidence];
  if (merged.length > 0) return merged.slice(0, 8);

  return [
    "飞书多维表侧栏打开插件",
    "选择销售对账或采购对账模式",
    "配置字段映射与对账日期",
    "查看对账结果并导出 Excel",
  ];
}

export function sellingPointHasTechnicalEvidence(sp: SellingPoint): boolean {
  return sp.evidence.some((e) => isTechnicalJargon(e) || /^\/[a-z]/i.test(e.trim()));
}
