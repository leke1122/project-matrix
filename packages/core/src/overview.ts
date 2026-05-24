import type { ProjectMeta, SellingPoint } from "./types.js";

export const OVERVIEW_SELLING_POINT_ID = "sp-overview";

export function isOverviewSellingPoint(sp: SellingPoint): boolean {
  return sp.kind === "overview" || sp.id === OVERVIEW_SELLING_POINT_ID;
}

export function featureSellingPoints(points: SellingPoint[]): SellingPoint[] {
  return points.filter((p) => !isOverviewSellingPoint(p));
}

/** 汇总细分卖点，生成「全功能概览」自媒体选题 */
export function buildOverviewSellingPoint(
  meta: ProjectMeta,
  features: SellingPoint[]
): SellingPoint {
  const modules = features.map((p) => p.title);
  const moduleLine =
    modules.length > 0
      ? `共 ${modules.length} 个能力模块：${modules.join("、")}`
      : "基于 README 与项目说明整理的全局能力介绍";

  const detailBullets = features
    .slice(0, 12)
    .map((p) => `${p.title} — ${p.summary.slice(0, 80)}`);

  const summary = [meta.description, moduleLine]
    .filter(Boolean)
    .join("。")
    .slice(0, 600);

  return {
    id: OVERVIEW_SELLING_POINT_ID,
    kind: "overview",
    title: `${meta.name} · 全功能概览`,
    summary,
    evidence:
      detailBullets.length > 0
        ? detailBullets
        : [meta.readmeExcerpt.slice(0, 200) || meta.description],
    source: "overview-synthetic",
  };
}
