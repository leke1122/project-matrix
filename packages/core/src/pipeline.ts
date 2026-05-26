import path from "node:path";
import type { CampaignBrief, PlatformId, SellingPoint } from "./types.js";
import type { MatrixConfig } from "./config.js";
import { resolveBrandForProject } from "./config.js";
import { isExpertProjectRoot, resolveExpertBrand } from "./expert-persona.js";
import { generateCampaignArtifacts } from "./generate.js";
import { loadCampaigns, saveCampaigns } from "./queue.js";
import { scanProject } from "./scan.js";

export function createCampaignBrief(input: {
  projectRoot: string;
  sellingPoint: SellingPoint;
  platforms: PlatformId[];
  config: MatrixConfig;
  campaignId: string;
  metaName?: string;
}): CampaignBrief {
  return {
    campaignId: input.campaignId,
    projectRoot: input.projectRoot,
    sellingPoint: input.sellingPoint,
    platforms: input.platforms,
    brand: isExpertProjectRoot(input.projectRoot, input.config)
      ? resolveExpertBrand(input.config)
      : resolveBrandForProject(input.config, input.projectRoot),
    brandEn: input.config.brandEn,
    assetHints: {
      screenshotUrls: input.config.assets.screenshotUrls,
      screenshotPaths: input.config.assets.screenshotPaths,
      suggestVideo: input.config.assets.video.enabled,
    },
    projectName: input.metaName,
  };
}

export async function runGenerateForCampaign(input: {
  matrixRoot: string;
  projectRoot: string;
  campaignId: string;
  config: MatrixConfig;
}): Promise<{ outputDir: string; previewPath: string }> {
  const { meta, sellingPoints } = await scanProject(input.projectRoot);
  const campaigns = await loadCampaigns(input.projectRoot);
  const record = campaigns.find((c) => c.campaignId === input.campaignId);
  if (!record) {
    throw new Error(`Campaign not found: ${input.campaignId}`);
  }

  const sp =
    sellingPoints.find((p) => p.id === record.sellingPointId) ??
    sellingPoints[0];
  if (!sp) throw new Error("No selling points in project");

  const brief = createCampaignBrief({
    projectRoot: input.projectRoot,
    sellingPoint: sp,
    platforms: record.platforms,
    config: input.config,
    campaignId: input.campaignId,
    metaName: meta.name,
  });

  const outputDir = path.resolve(
    input.matrixRoot,
    input.config.workflow.outputDir,
    input.campaignId
  );
  const contents = await generateCampaignArtifacts(brief, outputDir, {
    config: input.config,
  });

  record.status = "awaiting_confirm";
  record.contents = contents;
  await saveCampaigns(
    input.projectRoot,
    campaigns.map((c) => (c.campaignId === record.campaignId ? record : c))
  );

  return {
    outputDir,
    previewPath: path.join(outputDir, "PREVIEW.md"),
  };
}
