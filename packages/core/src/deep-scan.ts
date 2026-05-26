import { readFile, readdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { sanitizeCapabilityHints } from "./business-language.js";

export interface ProjectBrief {
  rootPath: string;
  name: string;
  description: string;
  /** README 全文（截断） */
  readmeFull: string;
  /** 其他文档片段 */
  docSnippets: Array<{ file: string; excerpt: string }>;
  packageInfo: {
    name: string;
    description: string;
    scripts: string[];
    dependencyNames: string[];
  } | null;
  /** 从路由/API/目录名推断的能力线索 */
  capabilityHints: string[];
  /** 扫描到的文件清单摘要 */
  structureHints: string[];
}

const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  ".next",
  "coverage",
  ".project-matrix",
]);

async function readTextSafe(filePath: string, maxChars: number): Promise<string> {
  try {
    const raw = await readFile(filePath, "utf-8");
    return raw.slice(0, maxChars);
  } catch {
    return "";
  }
}

async function listTopLevel(root: string): Promise<string[]> {
  try {
    const entries = await readdir(root, { withFileTypes: true });
    return entries
      .filter((e) => !e.name.startsWith(".") && !SKIP_DIRS.has(e.name))
      .slice(0, 40)
      .map((e) => (e.isDirectory() ? `${e.name}/` : e.name));
  } catch {
    return [];
  }
}

async function collectDocSnippets(root: string): Promise<ProjectBrief["docSnippets"]> {
  const out: ProjectBrief["docSnippets"] = [];
  const candidates: string[] = [];

  const rootMd = ["CHANGELOG.md", "docs/README.md", "docs/ARCHITECTURE.md"];
  for (const rel of rootMd) {
    const p = path.join(root, rel);
    if (existsSync(p)) candidates.push(p);
  }

  const docsDir = path.join(root, "docs");
  if (existsSync(docsDir)) {
    try {
      const files = await readdir(docsDir);
      for (const f of files) {
        if (/\.(md|txt)$/i.test(f)) {
          candidates.push(path.join(docsDir, f));
        }
      }
    } catch {
      /* ignore */
    }
  }

  for (const file of candidates.slice(0, 8)) {
    const excerpt = await readTextSafe(file, 2500);
    if (excerpt.trim().length > 80) {
      out.push({ file: path.relative(root, file), excerpt });
    }
  }
  return out;
}

function extractCapabilityHints(text: string): string[] {
  const hints = new Set<string>();
  const patterns = [
    /\/api\/[a-z0-9\-_/]+/gi,
    /\/[a-z][a-z0-9\-_/]{2,40}/g,
    /(登录|权限|对账|导出|激活码|插件|多维表|飞书|财务|报价|订单|SKU|库存|审批|报表)/g,
  ];
  for (const re of patterns) {
    for (const m of text.match(re) ?? []) {
      const s = m.trim().slice(0, 48);
      if (s.length >= 2) hints.add(s);
    }
  }
  return [...hints].slice(0, 30);
}

async function scanRouteFiles(root: string): Promise<string> {
  const routeFiles: string[] = [];
  const check = [
    "src",
    "apps",
    "packages",
    "server",
    "api",
    "pages",
    "app",
  ];
  for (const dir of check) {
    const full = path.join(root, dir);
    if (!existsSync(full)) continue;
    try {
      const walk = async (d: string, depth: number): Promise<void> => {
        if (depth > 3 || routeFiles.length > 6) return;
        const entries = await readdir(d, { withFileTypes: true });
        for (const e of entries) {
          if (SKIP_DIRS.has(e.name)) continue;
          const fp = path.join(d, e.name);
          if (e.isDirectory()) {
            await walk(fp, depth + 1);
          } else if (/\.(ts|tsx|js|jsx|vue|go|py)$/i.test(e.name)) {
            if (/route|router|api|handler|controller|page/i.test(e.name)) {
              routeFiles.push(fp);
            }
          }
        }
      };
      await walk(full, 0);
    } catch {
      /* ignore */
    }
  }

  let combined = "";
  for (const f of routeFiles.slice(0, 6)) {
    combined += (await readTextSafe(f, 4000)) + "\n";
  }
  return combined;
}

/** 比 scanProject 更深入：多读文档、目录结构、路由线索 */
export async function deepScanProject(rootPath: string): Promise<ProjectBrief> {
  const root = path.resolve(rootPath);
  const readmeFull = await readTextSafe(path.join(root, "README.md"), 12_000);
  const docSnippets = await collectDocSnippets(root);
  const structureHints = await listTopLevel(root);
  const routeText = await scanRouteFiles(root);

  let name = path.basename(root);
  let description = "";
  let packageInfo: ProjectBrief["packageInfo"] = null;

  const pkgPath = path.join(root, "package.json");
  if (existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(await readFile(pkgPath, "utf-8")) as {
        name?: string;
        description?: string;
        scripts?: Record<string, string>;
        dependencies?: Record<string, unknown>;
      };
      if (pkg.name) name = pkg.name;
      if (pkg.description) description = pkg.description;
      packageInfo = {
        name: pkg.name ?? name,
        description: pkg.description ?? "",
        scripts: Object.keys(pkg.scripts ?? {}).slice(0, 12),
        dependencyNames: Object.keys(pkg.dependencies ?? {}).slice(0, 25),
      };
    } catch {
      /* ignore */
    }
  }

  const corpus = [
    readmeFull,
    description,
    ...docSnippets.map((d) => d.excerpt),
    routeText,
    structureHints.join(" "),
  ].join("\n");

  const capabilityHints = extractCapabilityHints(corpus);

  if (!description && readmeFull) {
    description =
      readmeFull
        .split(/\r?\n\r?\n/)
        .map((b) => b.trim())
        .find((b) => b && !b.startsWith("#")) ?? "";
  }

  return {
    rootPath: root,
    name,
    description: description.slice(0, 500),
    readmeFull,
    docSnippets,
    packageInfo,
    capabilityHints: sanitizeCapabilityHints(capabilityHints),
    structureHints,
  };
}
