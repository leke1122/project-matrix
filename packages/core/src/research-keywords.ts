import path from "node:path";
import type { ProjectMeta, SellingPoint } from "./types.js";

export interface PlatformKeyword {
  term: string;
  platform: "xiaohongshu" | "wechat" | "douyin";
  reason: string;
}

export function buildProjectCorpus(
  meta: ProjectMeta,
  sellingPoints: SellingPoint[]
): string {
  return [
    meta.rootPath,
    meta.name,
    meta.description,
    meta.readmeExcerpt,
    ...sellingPoints.flatMap((sp) => [sp.title, sp.summary, ...sp.evidence]),
  ]
    .join("\n")
    .toLowerCase();
}

/** 从项目材料中提取种子关键词（不依赖 LLM，避免串项目） */
export function extractSeedKeywords(
  meta: ProjectMeta,
  sellingPoints: SellingPoint[]
): PlatformKeyword[] {
  const corpus = buildProjectCorpus(meta, sellingPoints);
  const seeds: PlatformKeyword[] = [];

  const rules: Array<{
    test: RegExp;
    terms: string[];
    reason: string;
  }> = [
    {
      test: /飞书|feishu|lark/i,
      terms: ["飞书多维表", "飞书插件", "飞书对账"],
      reason: "项目材料提及飞书",
    },
    {
      test: /多维表|bitable|base/i,
      terms: ["多维表插件", "多维表对账", "多维表自动化"],
      reason: "项目材料提及多维表",
    },
    {
      test: /对账|reconcil/i,
      terms: ["飞书对账插件", "多维表对账", "销售对账工具"],
      reason: "项目材料提及对账能力",
    },
    {
      test: /财务|finance|收款|付款|核销/i,
      terms: ["财务对账", "收付款对账", "财务插件"],
      reason: "项目材料提及财务/收付款",
    },
    {
      test: /插件|plugin|sidebar|侧边栏/i,
      terms: ["飞书侧边栏插件", "多维表插件开发"],
      reason: "项目材料提及插件形态",
    },
    {
      test: /wps/i,
      terms: ["WPS多维表", "WPS插件"],
      reason: "项目材料提及 WPS",
    },
    {
      test: /报价|quotation|订单/i,
      terms: ["报价管理系统", "订单对账"],
      reason: "项目材料提及报价/订单",
    },
    {
      test: /激活码|activation|license/i,
      terms: ["插件激活码", "SaaS激活码管理"],
      reason: "项目材料提及激活/授权",
    },
    {
      test: /excel|csv|导出/i,
      terms: ["对账结果导出", "Excel导出"],
      reason: "项目材料提及导出能力",
    },
    {
      test: /docker|prisma|next/i,
      terms: ["飞书插件开发", "Next.js插件"],
      reason: "项目材料提及技术栈（开发者向）",
    },
  ];

  const seen = new Set<string>();
  for (const rule of rules) {
    if (!rule.test.test(corpus)) continue;
    for (const term of rule.terms) {
      const key = term.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      seeds.push({
        term,
        platform: "xiaohongshu",
        reason: rule.reason,
      });
    }
  }

  return filterOutProjectFolderNames(seeds, meta.rootPath).slice(0, 10);
}

/** 排除项目文件夹名、仓库代号等无搜索价值的词 */
export function filterOutProjectFolderNames(
  keywords: PlatformKeyword[],
  projectRoot: string
): PlatformKeyword[] {
  const folder = path.basename(projectRoot).toLowerCase();
  const folderNorm = folder.replace(/[^a-z0-9\u4e00-\u9fff]/g, "");

  return keywords.filter((k) => {
    const term = k.term.trim();
    if (!term) return false;
    const t = term.toLowerCase();
    const tNorm = t.replace(/[^a-z0-9\u4e00-\u9fff]/g, "");

    if (t === folder || tNorm === folderNorm) return false;

    // 纯英文短代号且与文件夹名一致（如 dwdz）
    if (
      /^[a-z0-9_-]{2,12}$/i.test(term) &&
      !/[\u4e00-\u9fff]/.test(term) &&
      (t === folder || folder.startsWith(t) || t === folderNorm)
    ) {
      return false;
    }

    return true;
  });
}

/** 过滤 LLM 幻觉：关键词须与项目材料相关，且不得引入材料中未出现的竞品/历史项目词 */
export function filterKeywordsByProject(
  keywords: PlatformKeyword[],
  meta: ProjectMeta,
  sellingPoints: SellingPoint[]
): PlatformKeyword[] {
  const corpus = buildProjectCorpus(meta, sellingPoints);

  const blockedUnlessInCorpus = [
    { pattern: /wps/i, need: /wps/i },
    { pattern: /装修/, need: /装修/ },
    { pattern: /报价订单|报价系统/, need: /报价|订单/ },
    { pattern: /进销存/, need: /进销存/ },
    { pattern: /prisma/i, need: /prisma/i },
  ];

  return keywords.filter((k) => {
    const term = k.term.trim();
    if (!term) return false;

    for (const rule of blockedUnlessInCorpus) {
      if (rule.pattern.test(term) && !rule.need.test(corpus)) {
        return false;
      }
    }

    // 至少 2 个连续汉字或 4 个连续字母来自材料，或整词出现在材料中
    if (corpus.includes(term.toLowerCase())) return true;

    const han = term.match(/[\u4e00-\u9fff]{2,}/g) ?? [];
    if (han.some((h) => corpus.includes(h.toLowerCase()))) return true;

    const en = term.match(/[a-z0-9]{4,}/gi) ?? [];
    if (en.some((w) => corpus.includes(w.toLowerCase()))) return true;

    return false;
  });
}

export function mergeKeywords(
  primary: PlatformKeyword[],
  secondary: PlatformKeyword[],
  max = 12
): PlatformKeyword[] {
  const seen = new Set<string>();
  const out: PlatformKeyword[] = [];
  for (const k of [...primary, ...secondary]) {
    const key = k.term.trim().toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(k);
    if (out.length >= max) break;
  }
  return out;
}
