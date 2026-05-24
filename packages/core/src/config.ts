import { readFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { z } from "zod";

const ConfigSchema = z.object({
  brand: z.object({
    name: z.string().default("数字化顾问"),
    author: z.string().default(""),
    tone: z.string().default("专业、案例导向"),
    audience: z.string().default("中小企业数字化负责人"),
  }),
  projectRoots: z.record(z.string()).default({}),
  platforms: z
    .object({
      xiaohongshu: z
        .object({
          enabled: z.boolean().default(true),
          mcpUrl: z.string().default("http://127.0.0.1:18060"),
          defaultTags: z.array(z.string()).default([]),
        })
        .default({}),
      wechat: z
        .object({
          enabled: z.boolean().default(true),
          appId: z.string().default(""),
          appSecret: z.string().default(""),
          author: z.string().default(""),
        })
        .default({}),
    })
    .default({}),
  assets: z
    .object({
      screenshotUrls: z.array(z.string()).default([]),
      screenshotPaths: z.array(z.string()).default([]),
      video: z
        .object({
          enabled: z.boolean().default(false),
          ttsProvider: z.string().default("edge"),
          voice: z.string().default("zh-CN-XiaoxiaoNeural"),
        })
        .default({}),
    })
    .default({}),
  workflow: z
    .object({
      mode: z.enum(["semi", "full", "gen_only"]).default("semi"),
      requireConfirmBeforePublish: z.boolean().default(true),
      outputDir: z.string().default(".project-matrix/output"),
    })
    .default({}),
  screenarc: z
    .object({
      enabled: z.boolean().default(true),
      appPath: z.string().default(""),
      recordingsDir: z.string().default(""),
    })
    .default({}),
});

export type MatrixConfig = z.infer<typeof ConfigSchema>;

export async function loadConfig(cwd: string): Promise<MatrixConfig> {
  const candidates = [
    path.join(cwd, "project-matrix.config.json"),
    path.join(cwd, "project-matrix.config.example.json"),
  ];
  for (const file of candidates) {
    if (!existsSync(file)) continue;
    const raw = await readFile(file, "utf-8");
    return ConfigSchema.parse(JSON.parse(raw));
  }
  return ConfigSchema.parse({});
}

export function resolveProjectRoot(
  config: MatrixConfig,
  projectRoot?: string,
  alias?: string
): string {
  if (projectRoot) return path.resolve(projectRoot);
  if (alias && config.projectRoots[alias]) {
    return path.resolve(config.projectRoots[alias]);
  }
  return process.cwd();
}
