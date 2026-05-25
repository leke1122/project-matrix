import { readFile, readdir, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import type { ViralStructureReport } from "./research.js";

export async function loadLatestViralResearch(
  projectRoot: string
): Promise<ViralStructureReport | undefined> {
  const dir = path.join(projectRoot, ".project-matrix", "research");
  if (!existsSync(dir)) return undefined;
  try {
    const files = (await readdir(dir)).filter((f) => /^viral-.*\.json$/i.test(f));
    if (!files.length) return undefined;
    let latest = files[0];
    let latestTime = 0;
    for (const f of files) {
      const st = await stat(path.join(dir, f));
      if (st.mtimeMs > latestTime) {
        latestTime = st.mtimeMs;
        latest = f;
      }
    }
    return JSON.parse(
      await readFile(path.join(dir, latest), "utf-8")
    ) as ViralStructureReport;
  } catch {
    return undefined;
  }
}

/** Top 互动样本，供写稿 prompt 参考结构（非逐字抄袭） */
export function pickTopResearchNotes(
  report: ViralStructureReport,
  max = 8
): Array<{ title: string; likes: number; collects: number; keyword: string; url?: string }> {
  const scored: Array<{
    title: string;
    likes: number;
    collects: number;
    keyword: string;
    url?: string;
    score: number;
  }> = [];
  for (const s of report.samples ?? []) {
    for (const n of s.notes ?? []) {
      const title = String(n.title ?? "").trim();
      if (!title || title.includes("小红书笔记")) continue;
      const score = (n.collects ?? 0) * 2 + (n.likes ?? 0);
      scored.push({
        title,
        likes: n.likes ?? 0,
        collects: n.collects ?? 0,
        keyword: s.keyword,
        url: n.url,
        score,
      });
    }
  }
  scored.sort((a, b) => b.score - a.score);
  const seen = new Set<string>();
  const out: Array<{
    title: string;
    likes: number;
    collects: number;
    keyword: string;
    url?: string;
  }> = [];
  for (const x of scored) {
    if (seen.has(x.title)) continue;
    seen.add(x.title);
    out.push({
      title: x.title,
      likes: x.likes,
      collects: x.collects,
      keyword: x.keyword,
      url: x.url,
    });
    if (out.length >= max) break;
  }
  return out;
}
