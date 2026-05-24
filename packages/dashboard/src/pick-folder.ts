import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, unlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.join(__dirname, "..", "scripts", "pick-folder.ps1");

function pickOutputFile(): string {
  return path.join(os.tmpdir(), `project-matrix-pick-${process.pid}.txt`);
}

/** Windows 原生文件夹选择 */
export async function pickWindowsFolder(
  initialDir?: string
): Promise<{ path: string | null; error?: string }> {
  if (process.platform !== "win32") {
    return { path: null, error: "仅支持 Windows" };
  }

  if (!existsSync(SCRIPT_PATH)) {
    return { path: null, error: `缺少脚本: ${SCRIPT_PATH}` };
  }

  const outFile = pickOutputFile();
  await unlink(outFile).catch(() => {});

  const psArgs = [
    "-NoProfile",
    "-STA",
    "-ExecutionPolicy",
    "Bypass",
    "-WindowStyle",
    "Normal",
    "-File",
    SCRIPT_PATH,
    "-InitialDir",
    initialDir ?? "",
    "-OutFile",
    outFile,
  ];

  // 直接运行 PowerShell（勿用 start ProjectMatrixPick，会被当成 exe 名）
  const result = spawnSync("powershell.exe", psArgs, {
    windowsHide: false,
    timeout: 300_000,
    encoding: "utf8",
  });

  if (result.error) {
    return { path: null, error: result.error.message };
  }
  if (result.status !== 0 && result.stderr) {
    const err = result.stderr.trim();
    if (err) return { path: null, error: err };
  }

  try {
    if (!existsSync(outFile)) {
      return { path: null };
    }
    const picked = (await readFile(outFile, "utf-8")).trim().replace(/^\uFEFF/, "");
    await unlink(outFile).catch(() => {});
    return picked ? { path: picked } : { path: null };
  } catch (e) {
    return {
      path: null,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}
