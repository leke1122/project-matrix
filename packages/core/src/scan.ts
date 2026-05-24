import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { ProjectMeta, SellingPoint } from "./types.js";
import { buildOverviewSellingPoint } from "./overview.js";

function parseReadmeTable(readme: string): SellingPoint[] {
  const points: SellingPoint[] = [];
  const lines = readme.split(/\r?\n/);
  let inTable = false;

  for (const line of lines) {
    if (/^\|.+\|/.test(line) && /模块|功能|特点|优势|说明/.test(line)) {
      inTable = true;
      continue;
    }
    if (inTable) {
      if (!/^\|/.test(line)) {
        inTable = false;
        continue;
      }
      if (/^[\|\s\-:]+$/.test(line)) continue;
      const cells = line
        .split("|")
        .map((c) => c.trim())
        .filter(Boolean);
      if (cells.length >= 2 && !/模块|功能/.test(cells[0])) {
        points.push({
          id: `sp-${points.length + 1}`,
          kind: "feature",
          title: cells[0],
          summary: cells.slice(1).join(" — "),
          evidence: [line.trim()],
          source: "readme-table",
        });
      }
    }
  }
  return points;
}

function parseReadmeHeadings(readme: string): SellingPoint[] {
  const points: SellingPoint[] = [];
  const headingRe = /^#{2,3}\s+(.+)$/gm;
  const skip = new Set([
    "快速开始",
    "项目结构",
    "注意事项",
    "安装到手机",
    "生产部署",
    "对接真实",
  ]);
  let match: RegExpExecArray | null;
  while ((match = headingRe.exec(readme)) !== null) {
    const title = match[1].replace(/[（(].+[)）]/g, "").trim();
    if (skip.has(title) || title.length < 2) continue;
    const start = match.index + match[0].length;
    const next = readme.slice(start, start + 400);
    const summary = next
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#") && !l.startsWith("```"))
      .slice(0, 2)
      .join(" ");
    if (summary.length > 10) {
      points.push({
        id: `sp-h-${points.length + 1}`,
        kind: "feature",
        title,
        summary: summary.slice(0, 200),
        evidence: [title],
        source: "readme-heading",
      });
    }
  }
  return points;
}

export async function scanProject(rootPath: string): Promise<{
  meta: ProjectMeta;
  sellingPoints: SellingPoint[];
}> {
  const resolved = path.resolve(rootPath);
  const readmePath = path.join(resolved, "README.md");
  const pkgPath = path.join(resolved, "package.json");

  let readme = "";
  if (existsSync(readmePath)) {
    readme = await readFile(readmePath, "utf-8");
  }

  let name = path.basename(resolved);
  let description = "";
  const techStack: string[] = [];

  if (existsSync(pkgPath)) {
    const pkg = JSON.parse(await readFile(pkgPath, "utf-8")) as {
      name?: string;
      description?: string;
      dependencies?: Record<string, unknown>;
      devDependencies?: Record<string, unknown>;
    };
    if (pkg.name) name = pkg.name;
    if (pkg.description) description = pkg.description;
    techStack.push(
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {})
    );
  }

  const firstParagraph =
    readme
      .split(/\r?\n\r?\n/)
      .map((b) => b.trim())
      .find((b) => b && !b.startsWith("#")) ?? description;

  const fromTable = parseReadmeTable(readme);
  const fromHeadings = parseReadmeHeadings(readme);
  const merged = new Map<string, SellingPoint>();
  for (const p of [...fromTable, ...fromHeadings]) {
    if (!merged.has(p.title)) merged.set(p.title, p);
  }

  if (merged.size === 0 && firstParagraph) {
    merged.set("核心价值", {
      id: "sp-1",
      kind: "feature",
      title: "核心价值",
      summary: firstParagraph.slice(0, 300),
      evidence: [firstParagraph.slice(0, 120)],
      source: "inferred",
    });
  }

  const features = [...merged.values()];
  const meta: ProjectMeta = {
    rootPath: resolved,
    name,
    description: description || firstParagraph.slice(0, 200),
    techStack: techStack.slice(0, 20),
    readmeExcerpt: readme.slice(0, 1500),
  };

  /** 卖点列表只保留一条「全功能概览」，细分能力写入其 evidence */
  const sellingPoints: SellingPoint[] = [
    buildOverviewSellingPoint(meta, features),
  ];

  return { meta, sellingPoints };
}
