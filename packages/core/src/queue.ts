import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { CampaignRecord, PlatformId, SellingPoint } from "./types.js";

const STATE_FILE = "campaigns.json";

export function getStateDir(projectRoot: string): string {
  return path.join(projectRoot, ".project-matrix");
}

export async function loadCampaigns(projectRoot: string): Promise<CampaignRecord[]> {
  const file = path.join(getStateDir(projectRoot), STATE_FILE);
  if (!existsSync(file)) return [];
  const raw = await readFile(file, "utf-8");
  return JSON.parse(raw) as CampaignRecord[];
}

export async function saveCampaigns(
  projectRoot: string,
  campaigns: CampaignRecord[]
): Promise<void> {
  const dir = getStateDir(projectRoot);
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, STATE_FILE),
    JSON.stringify(campaigns, null, 2),
    "utf-8"
  );
}

export async function planBatchCampaigns(input: {
  projectRoot: string;
  sellingPoints: SellingPoint[];
  platforms: PlatformId[];
}): Promise<CampaignRecord[]> {
  const existing = await loadCampaigns(input.projectRoot);
  const planned: CampaignRecord[] = [];

  for (const sp of input.sellingPoints) {
    const campaignId = `camp-${sp.id}-${Date.now().toString(36)}`;
    planned.push({
      campaignId,
      projectRoot: input.projectRoot,
      sellingPointId: sp.id,
      sellingPointTitle: sp.title,
      createdAt: new Date().toISOString(),
      status: "planned",
      platforms: input.platforms,
      contents: [],
    });
  }

  await saveCampaigns(input.projectRoot, [...existing, ...planned]);
  return planned;
}
