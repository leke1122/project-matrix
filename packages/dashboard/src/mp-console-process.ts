import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import path from "node:path";
import type { MatrixConfig } from "@project-matrix/core";
import {
  getMpDataConsoleStatus,
  probeMpDataConsole,
  resolveMpDataConsoleApiUrl,
  resolveMpDataConsoleInstallDir,
  resolveMpDataConsoleUiUrl,
} from "@project-matrix/core";

let managedBackendPid: number | null = null;
let managedFrontendPid: number | null = null;

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

export function resolveMpConsolePaths(
  config: MatrixConfig,
  matrixRoot: string
): {
  installDir: string;
  venvPython: string;
  webDir: string;
  requirements: string;
  hasVenv: boolean;
  hasRequirements: boolean;
} {
  const installDir = resolveMpDataConsoleInstallDir(matrixRoot, config);
  const venvPython = path.join(installDir, ".venv", "Scripts", "python.exe");
  const venvPythonUnix = path.join(installDir, ".venv", "bin", "python");
  const py = existsSync(venvPython)
    ? venvPython
    : existsSync(venvPythonUnix)
      ? venvPythonUnix
      : venvPython;
  return {
    installDir,
    venvPython: py,
    webDir: path.join(installDir, "web"),
    requirements: path.join(installDir, "requirements.txt"),
    hasVenv: existsSync(venvPython) || existsSync(venvPythonUnix),
    hasRequirements: existsSync(path.join(installDir, "requirements.txt")),
  };
}

function spawnDetached(
  command: string,
  args: string[],
  cwd: string
): number | null {
  try {
    const child = spawn(command, args, {
      cwd,
      detached: true,
      stdio: "ignore",
      windowsHide: true,
      shell: process.platform === "win32",
      env: { ...process.env },
    });
    child.unref();
    return child.pid ?? null;
  } catch {
    return null;
  }
}

export async function waitForMpApiOnline(
  apiUrl: string,
  attempts = 25,
  intervalMs = 2_000
): Promise<boolean> {
  for (let i = 0; i < attempts; i++) {
    if (await probeMpDataConsole(apiUrl)) return true;
    await sleep(intervalMs);
  }
  return false;
}

export function getManagedMpConsolePids(): {
  backend: number | null;
  frontend: number | null;
} {
  return { backend: managedBackendPid, frontend: managedFrontendPid };
}

/** 启动 mp-data-console 后端（uvicorn :18011） */
export async function startMpDataConsoleBackend(
  config: MatrixConfig,
  matrixRoot: string
): Promise<{
  ok: boolean;
  message: string;
  alreadyRunning?: boolean;
  online?: boolean;
  pid?: number | null;
  installDir?: string;
}> {
  const apiUrl = resolveMpDataConsoleApiUrl(config);
  const paths = resolveMpConsolePaths(config, matrixRoot);

  if (await probeMpDataConsole(apiUrl)) {
    const st = await getMpDataConsoleStatus(apiUrl);
    return {
      ok: true,
      alreadyRunning: true,
      online: true,
      message: st.message,
      installDir: paths.installDir,
    };
  }

  if (!paths.hasRequirements) {
    return {
      ok: false,
      installDir: paths.installDir,
      message: `未找到 mp-data-console 源码：${paths.installDir}。请运行 npm run setup:wechat-console`,
    };
  }

  const pythonCmd = paths.hasVenv
    ? paths.venvPython
    : process.platform === "win32"
      ? "python"
      : "python3";

  if (!paths.hasVenv) {
    return {
      ok: false,
      installDir: paths.installDir,
      message: `未找到虚拟环境 ${paths.venvPython}。请运行 npm run setup:wechat-console`,
    };
  }

  managedBackendPid = spawnDetached(
    pythonCmd,
    ["-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "18011"],
    paths.installDir
  );

  if (!managedBackendPid) {
    return {
      ok: false,
      installDir: paths.installDir,
      message: "启动 uvicorn 失败",
    };
  }

  const online = await waitForMpApiOnline(apiUrl);
  return {
    ok: online,
    online,
    pid: managedBackendPid,
    installDir: paths.installDir,
    message: online
      ? "公众号库后端已启动（:18011）"
      : "进程已启动，但 API 暂未就绪，请稍后在「公众号库」页刷新",
  };
}

/** 启动 mp-data-console 前端（Vite :5173） */
export async function startMpDataConsoleFrontend(
  config: MatrixConfig,
  matrixRoot: string
): Promise<{ ok: boolean; message: string; pid?: number | null }> {
  const uiUrl = resolveMpDataConsoleUiUrl(config);
  const paths = resolveMpConsolePaths(config, matrixRoot);

  if (!existsSync(path.join(paths.webDir, "package.json"))) {
    return {
      ok: false,
      message: `未找到前端目录：${paths.webDir}`,
    };
  }

  try {
    const probe = await fetch(uiUrl, { method: "GET" }).then(() => true).catch(() => false);
    if (probe) {
      return { ok: true, message: "公众号库前端已在运行" };
    }
  } catch {
    /* continue start */
  }

  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  managedFrontendPid = spawnDetached(
    npm,
    ["run", "dev", "--", "--host", "127.0.0.1", "--port", "5173"],
    paths.webDir
  );

  return {
    ok: !!managedFrontendPid,
    pid: managedFrontendPid,
    message: managedFrontendPid
      ? "公众号库前端启动中（:5173），约 10 秒后可在本页嵌入界面打开"
      : "启动前端失败",
  };
}

/** 一键启动后端 + 前端（融合栈默认入口） */
export async function startMpDataConsoleStack(
  config: MatrixConfig,
  matrixRoot: string
): Promise<{
  ok: boolean;
  backend: Awaited<ReturnType<typeof startMpDataConsoleBackend>>;
  frontend: Awaited<ReturnType<typeof startMpDataConsoleFrontend>>;
}> {
  const backend = await startMpDataConsoleBackend(config, matrixRoot);
  const frontend = backend.ok
    ? await startMpDataConsoleFrontend(config, matrixRoot)
    : { ok: false, message: "跳过后端未就绪" };
  return {
    ok: backend.ok,
    backend,
    frontend,
  };
}

/** mp-data-console 推荐 Python 3.11–3.12；3.14 等新版缺少 lxml 预编译包，会触发 C++ 编译失败 */
function resolveMpConsolePythonCmd(): { cmd: string; args: string[]; label: string } {
  if (process.platform === "win32") {
    for (const ver of ["3.12", "3.11"]) {
      const probe = spawnSync("py", [`-${ver}`, "--version"], {
        encoding: "utf-8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      if (probe.status === 0) {
        return { cmd: "py", args: [`-${ver}`], label: `py -${ver}` };
      }
    }
  }
  return {
    cmd: process.platform === "win32" ? "python" : "python3",
    args: [],
    label: process.platform === "win32" ? "python" : "python3",
  };
}

/** 检测 git / python / node 并尝试 clone + 安装（Windows 友好） */
export function runMpConsoleSetup(matrixRoot: string): {
  ok: boolean;
  message: string;
  log: string[];
} {
  const installDir = path.join(matrixRoot, "vendor", "mp-data-console");
  const log: string[] = [];
  const run = (cmd: string, args: string[], cwd: string) => {
    const r = spawnSync(cmd, args, {
      cwd,
      encoding: "utf-8",
      stdio: ["ignore", "pipe", "pipe"],
      shell: process.platform === "win32",
    });
    if (r.stdout) log.push(r.stdout.trim());
    if (r.stderr) log.push(r.stderr.trim());
    return r.status === 0;
  };

  mkdirSync(path.join(matrixRoot, "vendor"), { recursive: true });

  if (!existsSync(path.join(installDir, "requirements.txt"))) {
    log.push("git clone mp-data-console …");
    if (
      !run(
        "git",
        [
          "clone",
          "https://github.com/joshleeeeee/mp-data-console.git",
          installDir,
        ],
        matrixRoot
      )
    ) {
      return {
        ok: false,
        message: "git clone 失败，请检查网络或手动 clone 到 vendor/mp-data-console",
        log,
      };
    }
  } else {
    log.push("installDir 已存在，跳过 clone");
  }

  log.push("python -m venv .venv");
  const pyLauncher = resolveMpConsolePythonCmd();
  log.push(`使用 ${pyLauncher.label} 创建虚拟环境`);
  if (!run(pyLauncher.cmd, [...pyLauncher.args, "-m", "venv", ".venv"], installDir)) {
    return {
      ok: false,
      message:
        "创建 venv 失败。Windows 请安装 Python 3.12（py -3.12），mp-data-console 暂不支持 Python 3.14。",
      log,
    };
  }

  const py = path.join(installDir, ".venv", "Scripts", "python.exe");
  const pyUnix = path.join(installDir, ".venv", "bin", "python");
  const python = existsSync(py) ? py : pyUnix;

  log.push("pip install -r requirements.txt");
  if (!run(python, ["-m", "pip", "install", "-r", "requirements.txt"], installDir)) {
    const tail = log.at(-1) ?? "";
    const needsBuildTools = /Visual C\+\+|failed building wheel for lxml/i.test(tail);
    return {
      ok: false,
      message: needsBuildTools
        ? "pip install 失败：当前 Python 版本过新（如 3.14），lxml 无预编译包。请用 py -3.12 重建 venv，或安装 Microsoft C++ Build Tools。"
        : "pip install 失败，请查看 log 末尾错误信息",
      log,
    };
  }

  log.push("npm install (web)");
  if (!run("npm", ["install"], path.join(installDir, "web"))) {
    return { ok: false, message: "web npm install 失败", log };
  }

  return {
    ok: true,
    message: `安装完成：${installDir}。请返回控制台点「启动公众号库」。`,
    log,
  };
}
