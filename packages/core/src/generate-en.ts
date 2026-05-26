import type { CampaignBrief, GeneratedContent } from "./types.js";
import { isOverviewSellingPoint } from "./overview.js";
import path from "node:path";

export interface BrandEnProfile {
  name: string;
  author: string;
  tone: string;
  audience: string;
}

export function resolveBrandEn(brief: CampaignBrief): BrandEnProfile {
  if (brief.brandEn) return brief.brandEn;
  return {
    name: brief.brand.name || "Digital Delivery",
    author: brief.brand.author || "",
    tone: "Professional, case-study driven, no hype",
    audience:
      brief.brand.audience ||
      "SMB teams evaluating custom spreadsheet / lightweight ops tools",
  };
}

function projectLabel(brief: CampaignBrief): string {
  return brief.projectName ?? path.basename(brief.projectRoot);
}

function evidenceBlock(evidence: string[]): string {
  if (!evidence.length) return "- (See project README for module list)";
  return evidence
    .slice(0, 8)
    .map((line) => {
      const [head, ...rest] = line.split(" — ");
      const detail = rest.join(" — ").trim();
      return detail ? `- **${head.trim()}** — ${detail}` : `- ${line.trim()}`;
    })
    .join("\n");
}

/** Split thread segments; each segment should stay under ~280 chars when posting */
function formatXThread(segments: string[]): string {
  const parts = segments.map((s) => s.trim()).filter(Boolean);
  const header = [
    `> Copy each block below as a separate post (thread). Max ~280 characters per post.`,
    `> Redact client names, amounts, and internal system names before publishing.`,
    ``,
  ].join("\n");
  const body = parts
    .map((text, i) => `### ${i + 1}/${parts.length}\n\n${text}\n`)
    .join("\n");
  return header + body;
}

function clampTweet(s: string, max = 275): string {
  const t = s.trim();
  if (t.length <= max) return t;
  return t.slice(0, max - 1) + "…";
}

export function xThreadTemplate(brief: CampaignBrief): GeneratedContent {
  const { sellingPoint } = brief;
  const brand = resolveBrandEn(brief);
  const projectName = projectLabel(brief);
  const hook = sellingPoint.title.slice(0, 80);

  const segments = [
    clampTweet(
      `Most ${brand.audience.split(",")[0]?.trim() || "teams"} still run "${hook}" on spreadsheets + group chats.\n\nWe shipped ${projectName} for one real client (redacted). Here's the playbook 🧵`
    ),
    clampTweet(
      `Problem:\n${sellingPoint.summary.slice(0, 220)}\n\nNo magic — just a focused workflow + permissions + export in the acceptance checklist.`
    ),
    clampTweet(
      `What we implemented (${hook}):\n${sellingPoint.evidence
        .slice(0, 3)
        .map((e) => `• ${e.split(" — ")[0]?.trim() || e}`)
        .join("\n")
        .slice(0, 240)}`
    ),
    clampTweet(
      `Before → After (typical):\n• Before: copy/paste, version chaos\n• After: single source of truth, role-based edits, mobile + export in UAT\n\n${brand.tone}.`
    ),
    clampTweet(
      `Who it's for:\n${brand.audience}\n\nNot a generic SaaS pitch — a delivery pattern you can replicate on Feishu Bitable / spreadsheet stacks.`
    ),
    clampTweet(
      `Want the field checklist + demo walkthrough?\n\nReply "CHECKLIST" or DM me.\n\n#BuildInPublic #DigitalTransformation #NoCode`
    ),
  ];

  const title = `${hook} — ${projectName} (thread)`;
  const body = formatXThread(segments);

  return {
    platform: "x",
    title: title.slice(0, 80),
    body,
    tags: ["BuildInPublic", "DigitalTransformation", "NoCode"],
    imagePaths: [],
    status: "draft",
  };
}

export function xOverviewThreadTemplate(brief: CampaignBrief): GeneratedContent {
  const { sellingPoint } = brief;
  const brand = resolveBrandEn(brief);
  const projectName = projectLabel(brief);
  const modules = sellingPoint.evidence.slice(0, 7);

  const segments = [
    clampTweet(
      `One thread on everything ${projectName} does — for decision-makers who need the full picture before a demo.\n\nBuilt for ${brand.audience} 🧵`
    ),
    clampTweet(`Positioning:\n${sellingPoint.summary.slice(0, 260)}`),
    clampTweet(
      `Capability map (${modules.length} modules):\n${modules
        .map((m, i) => `${i + 1}. ${m.split(" — ")[0]?.trim() || m}`)
        .join("\n")
        .slice(0, 260)}`
    ),
    clampTweet(
      `Why a single overview post matters:\n• Faster stakeholder buy-in\n• One link for procurement / ops lead\n• Then deep-dive demos per module`
    ),
    clampTweet(
      `Delivery notes we always include in UAT:\n• Role-based permissions\n• Mock data first, then import\n• Mobile + export signed off\n\n${brand.tone}.`
    ),
    clampTweet(
      `Comment "OVERVIEW" for the module checklist.\n\n#SaaS #Operations #Spreadsheet`
    ),
  ];

  return {
    platform: "x",
    title: `${projectName} — full capability thread`,
    body: formatXThread(segments),
    tags: ["SaaS", "Operations"],
    imagePaths: [],
    status: "draft",
  };
}

export function linkedinTemplate(brief: CampaignBrief): GeneratedContent {
  const { sellingPoint } = brief;
  const brand = resolveBrandEn(brief);
  const projectName = projectLabel(brief);
  const authorLine = brand.author ? `\n\n— ${brand.author}, ${brand.name}` : "";

  const title = `${sellingPoint.title} — a real ${projectName} delivery pattern`;
  const body = `${sellingPoint.summary}

If you lead ops or delivery for ${brand.audience}, you've probably seen "${sellingPoint.title}" done with spreadsheets, WeChat groups, and hope.

**What we built (client details redacted)**

${evidenceBlock(sellingPoint.evidence)}

**Why it matters**

- Single workflow instead of scattered files
- Permissions aligned to roles (not "everyone edits everything")
- Export + mobile included in acceptance — fewer go-live surprises

**Before / after**

| Before | After |
|--------|--------|
| Manual reconciliation, long email threads | One system of record |
| Hard to demo to decision-makers | Module-by-module or full overview |
| Risky go-live | Mock → import → UAT checklist |

**Tone of delivery:** ${brand.tone}

**Next step**

Comment **CHECKLIST** if you want the field list / demo outline we use in discovery calls.

#DigitalTransformation #Operations #B2B #NoCode${authorLine}`;

  return {
    platform: "linkedin",
    title: title.slice(0, 120),
    body,
    tags: ["DigitalTransformation", "Operations", "B2B"],
    imagePaths: [],
    status: "draft",
  };
}

export function linkedinOverviewTemplate(brief: CampaignBrief): GeneratedContent {
  const { sellingPoint } = brief;
  const brand = resolveBrandEn(brief);
  const projectName = projectLabel(brief);
  const authorLine = brand.author ? `\n\n— ${brand.author}, ${brand.name}` : "";

  const title = `${projectName} — full capability overview for decision-makers`;
  const body = `Many teams don't need another feature demo — they need **one credible map** of what the system covers before they involve finance, ops, and IT.

**${projectName} in one sentence**

${sellingPoint.summary}

**Module map**

${evidenceBlock(sellingPoint.evidence)}

**How we recommend rolling it out**

1. Share this overview with stakeholders (link or PDF export)
2. Run mock-data walkthroughs per role
3. Sign off mobile + export before production import

**Who this is for:** ${brand.audience}

**Our delivery style:** ${brand.tone}

Comment **OVERVIEW** if you want a prioritized demo sequence for your industry and team size.

#DigitalDelivery #EnterpriseSoftware #Operations${authorLine}`;

  return {
    platform: "linkedin",
    title: title.slice(0, 120),
    body,
    imagePaths: [],
    status: "draft",
  };
}

export function facebookTemplate(brief: CampaignBrief): GeneratedContent {
  const brand = resolveBrandEn(brief);
  const projectName = projectLabel(brief);
  const { sellingPoint } = brief;
  const hook = sellingPoint.title.slice(0, 80);

  const body = [
    `Still running "${hook}" on spreadsheets and group chats?`,
    ``,
    `${sellingPoint.summary.slice(0, 400)}`,
    ``,
    `We help ${brand.audience.split(",")[0]?.trim() || "SMB teams"} plug lightweight tools together — Feishu Bitable, n8n, RPA — without a six-figure ERP project.`,
    ``,
    `Comment "STACK" for the tool blueprint (redacted case study from ${projectName}).`,
    ``,
    `#SmallBusiness #Operations #DigitalTransformation`,
  ].join("\n");

  return {
    platform: "facebook",
    title: `${hook} — tool-socket playbook`.slice(0, 100),
    body,
    tags: ["SmallBusiness", "Operations", "DigitalTransformation"],
    imagePaths: [],
    status: "draft",
  };
}

export function resolveEnglishGenerator(
  platform: "x" | "linkedin" | "facebook",
  brief: CampaignBrief
): ((b: CampaignBrief) => GeneratedContent) | undefined {
  const overview = isOverviewSellingPoint(brief.sellingPoint);
  if (platform === "x") {
    return overview ? xOverviewThreadTemplate : xThreadTemplate;
  }
  if (platform === "linkedin") {
    return overview ? linkedinOverviewTemplate : linkedinTemplate;
  }
  if (platform === "facebook") {
    return facebookTemplate;
  }
  return undefined;
}
