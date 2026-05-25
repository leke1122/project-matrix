import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

let cachedRedbookBin: string | null = null;

/** Windows 下 Node 子进程需使用 redbook.cmd 的完整路径 */
export async function resolveRedbookExecutable(): Promise<string | null> {
  if (cachedRedbookBin) return cachedRedbookBin;
  try {
    if (process.platform === "win32") {
      const { stdout } = await execFileAsync(
        process.env.ComSpec || "cmd.exe",
        ["/c", "where redbook"],
        { timeout: 5_000, windowsHide: true }
      );
      const line = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.length > 0);
      if (line) {
        cachedRedbookBin = resolveWindowsNpmShim(line);
        return cachedRedbookBin;
      }
      cachedRedbookBin = "redbook.cmd";
      return cachedRedbookBin;
    }
    const { stdout } = await execFileAsync("which", ["redbook"], {
      timeout: 5_000,
    });
    const line = stdout.split(/\r?\n/)[0]?.trim();
    cachedRedbookBin = line || "redbook";
    return cachedRedbookBin;
  } catch {
    return null;
  }
}

function resolveWindowsNpmShim(line: string): string {
  const base = line.replace(/\.(cmd|exe|ps1)$/i, "");
  const cmdPath = `${base}.cmd`;
  if (existsSync(cmdPath)) return cmdPath;
  if (existsSync(line)) return line;
  const dir = path.dirname(line);
  const named = path.join(dir, "redbook.cmd");
  if (existsSync(named)) return named;
  return cmdPath;
}

export async function probeRedbookCliInstalled(): Promise<boolean> {
  return (await resolveRedbookExecutable()) !== null;
}

export async function runRedbookCli(
  args: string[],
  timeoutMs = 90_000
): Promise<string> {
  const bin = await resolveRedbookExecutable();
  if (!bin) {
    throw new Error(
      "未找到 redbook CLI。请执行：npm i -g @lucasygu/redbook，并确保 %APPDATA%\\npm 在 PATH 中"
    );
  }

  const env = { ...process.env };
  const nodeDir = path.dirname(process.execPath);
  if (process.platform === "win32") {
    const parts = [nodeDir];
    if (env.APPDATA) parts.push(`${env.APPDATA}\\npm`);
    const existing = env.PATH ?? "";
    env.PATH = [...parts, existing].filter(Boolean).join(";");
  } else if (!env.PATH?.includes(nodeDir)) {
    env.PATH = `${nodeDir}:${env.PATH ?? ""}`;
  }

  if (process.platform === "win32") {
    const { stdout, stderr } = await execFileAsync(
      process.env.ComSpec || "cmd.exe",
      ["/c", bin, ...args],
      { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024, env }
    );
    return [stdout, stderr].filter(Boolean).join("\n").trim();
  }

  const { stdout, stderr } = await execFileAsync(bin, args, {
    timeout: timeoutMs,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024,
    env,
  });
  return [stdout, stderr].filter(Boolean).join("\n").trim();
}
