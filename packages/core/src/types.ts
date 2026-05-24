export type PlatformId = "xiaohongshu" | "wechat" | "douyin" | "x";

export interface SellingPoint {
  id: string;
  title: string;
  summary: string;
  evidence: string[];
  source: "readme-table" | "readme-heading" | "package-json" | "inferred";
}

export interface ProjectMeta {
  rootPath: string;
  name: string;
  description: string;
  techStack: string[];
  readmeExcerpt: string;
}

export interface CampaignBrief {
  campaignId: string;
  projectRoot: string;
  projectName?: string;
  sellingPoint: SellingPoint;
  platforms: PlatformId[];
  brand: {
    name: string;
    author: string;
    tone: string;
    audience: string;
  };
  assetHints: {
    screenshotUrls: string[];
    screenshotPaths: string[];
    suggestVideo: boolean;
  };
}

export interface GeneratedContent {
  platform: PlatformId;
  title: string;
  body: string;
  tags?: string[];
  imagePaths: string[];
  status: "draft" | "ready" | "published";
}

export interface CampaignRecord {
  campaignId: string;
  projectRoot: string;
  sellingPointId: string;
  createdAt: string;
  status: "planned" | "generated" | "awaiting_confirm" | "published" | "failed";
  platforms: PlatformId[];
  contents: GeneratedContent[];
  publishLog?: string[];
}
