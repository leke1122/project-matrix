export type PlatformId =
  | "xiaohongshu"
  | "wechat"
  | "toutiao"
  | "douyin"
  | "x"
  | "linkedin"
  | "facebook";

export interface BrandProfile {
  name: string;
  author: string;
  tone: string;
  audience: string;
}

export type SellingPointKind = "feature" | "overview";

export interface SellingPoint {
  id: string;
  title: string;
  summary: string;
  evidence: string[];
  source:
    | "readme-table"
    | "readme-heading"
    | "package-json"
    | "inferred"
    | "overview-synthetic";
  /** feature=细分卖点；overview=全功能概览（适合一篇讲完型内容） */
  kind?: SellingPointKind;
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
  brand: BrandProfile;
  /** English brand voice for X / LinkedIn drafts */
  brandEn?: BrandProfile;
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
  /** 规划时写入，便于列表展示（尤其全功能概览） */
  sellingPointTitle?: string;
  createdAt: string;
  status: "planned" | "generated" | "awaiting_confirm" | "published" | "failed";
  platforms: PlatformId[];
  contents: GeneratedContent[];
  publishLog?: string[];
}
