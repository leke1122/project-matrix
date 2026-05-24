import { copyFile, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import os from "node:os";

export interface ScreenArcConfig {
  enabled: boolean;
  /** Installed ScreenArc.exe (optional — used to launch app) */
  appPath: string;
  /** Default: %USERPROFILE%\.screenarc */
  recordingsDir: string;
}

export interface ScreenArcRecording {
  baseName: string;
  screenVideoPath: string;
  metadataPath: string;
  webcamVideoPath?: string;
  createdAt: string;
  sizeBytes: number;
}

export function defaultScreenArcRecordingsDir(): string {
  const home = process.env.USERPROFILE || process.env.HOME || os.homedir();
  return path.join(home, ".screenarc");
}

export function resolveScreenArcConfig(
  partial?: Partial<ScreenArcConfig>
): ScreenArcConfig {
  return {
    enabled: partial?.enabled ?? true,
    appPath: partial?.appPath ?? "",
    recordingsDir:
      partial?.recordingsDir?.trim() || defaultScreenArcRecordingsDir(),
  };
}

/** List ScreenArc raw recordings (before editor export). */
export async function listScreenArcRecordings(
  recordingsDir: string
): Promise<ScreenArcRecording[]> {
  if (!existsSync(recordingsDir)) return [];

  const files = await readdir(recordingsDir);
  const screenMp4 = files.filter(
    (f) => f.startsWith("ScreenArc-recording-") && f.endsWith("-screen.mp4")
  );

  const items: ScreenArcRecording[] = [];
  for (const file of screenMp4) {
    const baseName = file.replace(/-screen\.mp4$/, "");
    const screenVideoPath = path.join(recordingsDir, file);
    const metadataPath = path.join(recordingsDir, `${baseName}.json`);
    const webcamPath = path.join(recordingsDir, `${baseName}-webcam.mp4`);
    const st = await stat(screenVideoPath);
    items.push({
      baseName,
      screenVideoPath,
      metadataPath,
      webcamVideoPath: existsSync(webcamPath) ? webcamPath : undefined,
      createdAt: st.mtime.toISOString(),
      sizeBytes: st.size,
    });
  }

  return items.sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}

/** Copy a finished export (or raw screen mp4) into a campaign folder. */
export async function attachVideoToCampaign(input: {
  sourceVideoPath: string;
  matrixRoot: string;
  outputDirRel: string;
  campaignId: string;
  label?: string;
}): Promise<{ destPath: string; relativeUrl: string }> {
  const destDir = path.join(
    input.matrixRoot,
    input.outputDirRel,
    input.campaignId,
    "video"
  );
  await mkdir(destDir, { recursive: true });
  const ext = path.extname(input.sourceVideoPath) || ".mp4";
  const name = `${input.label ?? "screenarc"}${ext}`;
  const destPath = path.join(destDir, name);
  await copyFile(input.sourceVideoPath, destPath);

  const manifestPath = path.join(destDir, "manifest.json");
  let manifest: { files: string[] } = { files: [] };
  if (existsSync(manifestPath)) {
    manifest = JSON.parse(await readFile(manifestPath, "utf-8")) as {
      files: string[];
    };
  }
  if (!manifest.files.includes(name)) manifest.files.push(name);
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2), "utf-8");

  return {
    destPath,
    relativeUrl: `/api/output/${input.campaignId}/video/${name}`,
  };
}
