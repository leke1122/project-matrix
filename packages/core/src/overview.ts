import type { ProjectMeta, SellingPoint } from "./types.js";
import {
  businessModulesFromSellingPoint,
  filterBusinessStrings,
  humanizeCapabilityLabel,
  isTechnicalJargon,
} from "./business-language.js";

function isTechnicalSummary(text: string): boolean {
  return isTechnicalJargon(text) || /\/api\/|`GET |docker/i.test(text);
}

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
  const modules = filterBusinessStrings(
    features.map((p) => humanizeCapabilityLabel(p.title) ?? p.title)
  );
  const moduleLine =
    modules.length > 0
      ? `核心能力：${modules.slice(0, 6).join("、")}`
      : "基于 README 与项目说明整理的业务能力介绍";

  const detailBullets = features
    .slice(0, 12)
    .map((p) => {
      const label = humanizeCapabilityLabel(p.title) ?? p.title;
      const sum = p.summary.slice(0, 80);
      return sum && !isTechnicalSummary(sum)
        ? `${label} — ${sum}`
        : label;
    })
    .filter((line) => line.length > 2);

  const summary = [meta.description, moduleLine]
    .filter(Boolean)
    .join("。")
    .slice(0, 600);

  return {
    id: OVERVIEW_SELLING_POINT_ID,
    kind: "overview",
    title: "全功能概览",
    summary,
    evidence:
      detailBullets.length > 0
        ? detailBullets
        : businessModulesFromSellingPoint({
            id: OVERVIEW_SELLING_POINT_ID,
            kind: "overview",
            title: "全功能概览",
            summary: meta.description,
            evidence: [meta.description],
            source: "overview-synthetic",
          }),
    source: "overview-synthetic",
  };
}
