import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import type { MatrixConfig } from "@project-matrix/core";
import {
  getXhsMcpStatus,
  probeXhsMcp,
  resolveXhsResearchMcpUrl,
} from "@project-matrix/core";

const DEFAULT_INSTALL_DIR = "E:\\tools\\xiaohongshu-mcp";
const DEFAULT_EXECUTABLE = "xiaohongshu-mcp-windows-amd64.exe";
const DEFAULT_LOGIN_EXECUTABLE = "xiaohongshu-login-windows-amd64.exe";

let managedPid: number | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function resolveXhsMcpInstallPaths(config: MatrixConfig): {
  installDir: string;
  exePath: string;
  dataDir: string;
  imagesDir: string;
} {
  const xhs = config.platforms?.xiaohongshu;
  const installDir = path.resolve(
    xhs?.mcpInstallDir?.trim() ||
      process.env.XHS_MCP_INSTALL_DIR ||
      DEFAULT_INSTALL_DIR
  );
  const exeName =
    xhs?.mcpExecutable?.trim() ||
    process.env.XHS_MCP_EXECUTABLE ||
    DEFAULT_EXECUTABLE;
  const exePath = path.join(installDir, exeName);
  return {
    installDir,
    exePath,
    dataDir: path.join(installDir, "data"),
    imagesDir: path.join(installDir, "images"),
  };
}

export async function waitForXhsMcpOnline(
  mcpUrl: string,
  attempts = 30,
  intervalMs = 3_000
): Promise<boolean> {
  for (let i = 0; i < attempts; i++) {
    if (await probeXhsMcp(mcpUrl)) return true;
    await sleep(intervalMs);
  }
  return false;
}

export async function startXhsMcpService(config: MatrixConfig): Promise<{
  ok: boolean;
  message: string;
  alreadyRunning?: boolean;
  online?: boolean;
  pid?: number | null;
  installDir?: string;
  exePath?: string;
}> {
  const mcpUrl = resolveXhsResearchMcpUrl(config);
  const { installDir, exePath, dataDir, imagesDir } =
    resolveXhsMcpInstallPaths(config);

  if (await probeXhsMcp(mcpUrl)) {
    const status = await getXhsMcpStatus(mcpUrl);
    return {
      ok: true,
      alreadyRunning: true,
      online: true,
      message: status.loggedIn
        ? "调研小号 MCP 已在运行且已登录"
        : "调研小号 MCP 已在运行，请扫码登录",
      installDir,
      exePath,
    };
  }

  if (!existsSync(exePath)) {
    return {
      ok: false,
      message: `未找到 MCP 程序：${exePath}。请确认已下载到 ${installDir}`,
      installDir,
      exePath,
    };
  }

  for (const dir of [dataDir, imagesDir]) {
    if (!existsSync(dir)) {
      const { mkdirSync } = await import("node:fs");
      mkdirSync(dir, { recursive: true });
    }
  }

  try {
    const child = spawn(exePath, [], {
      cwd: installDir,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      env: { ...process.env },
    });
    child.unref();
    managedPid = child.pid ?? null;
  } catch (e) {
    return {
      ok: false,
      message: `启动失败：${e instanceof Error ? e.message : String(e)}`,
      installDir,
      exePath,
    };
  }

  const online = await waitForXhsMcpOnline(mcpUrl);
  if (!online) {
    return {
      ok: false,
      pid: managedPid,
      online: false,
      message:
        "进程已启动，但 90 秒内未检测到 health。首次运行可能在下载浏览器组件，请稍后再点「刷新状态」。",
      installDir,
      exePath,
    };
  }

  return {
    ok: true,
    online: true,
    pid: managedPid,
    message: "调研小号 MCP 已启动（端口 18060）",
    installDir,
    exePath,
  };
}

export function getManagedXhsMcpPid(): number | null {
  return managedPid;
}

/** 弹出独立登录窗口（Defender 拦截 API 二维码时的备用方案） */
export function launchXhsLoginWindow(config: MatrixConfig): {
  ok: boolean;
  message: string;
  loginExePath?: string;
} {
  const { installDir } = resolveXhsMcpInstallPaths(config);
  const loginExePath = path.join(installDir, DEFAULT_LOGIN_EXECUTABLE);
  if (!existsSync(loginExePath)) {
    return {
      ok: false,
      loginExePath,
      message: `未找到登录程序：${loginExePath}`,
    };
  }

  try {
    const child = spawn(loginExePath, [], {
      cwd: installDir,
      detached: true,
      stdio: "ignore",
      windowsHide: false,
      env: { ...process.env },
    });
    child.unref();
    return {
      ok: true,
      loginExePath,
      message:
        "已打开登录窗口。请在小红书页面扫码登录，完成后回到控制台点「刷新状态」。若窗口未出现，请检查 Windows 安全中心是否拦截。",
    };
  } catch (e) {
    return {
      ok: false,
      loginExePath,
      message: `打开登录窗口失败：${e instanceof Error ? e.message : String(e)}`,
    };
  }
}
