import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { access, realpath, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { assertMcpServerDefinition, checkedMcpEnvValues, type McpServerDefinition } from "./mcp.js";

export interface StdioRuntimeResult { available: boolean; resolvedPath?: string; message?: string }
export interface StdioRuntimeOptions { pathValue?: string; searchDirs?: readonly string[]; userHome?: string }
export interface McpConnectionResult {
  status: "ok" | "oauth_required" | "auth_failed" | "unreachable" | "runtime_missing" | "confirmation_required" | "protocol_error";
  message: string;
  httpStatus?: number;
}
export interface McpConnectionOptions {
  allowSpawn?: boolean;
  timeoutMs?: number;
  fetch?: typeof globalThis.fetch;
  /** 仅供主进程或测试注入，IPC 不接受这些字段。 */
  environment?: NodeJS.ProcessEnv;
  runtime?: StdioRuntimeOptions;
}

/** 仅检查文件是否可执行，不运行版本命令、Shell 或安装程序。 */
export async function checkStdioRuntime(command: string, options: StdioRuntimeOptions = {}): Promise<StdioRuntimeResult> {
  if (typeof command !== "string" || !command.trim() || /[\r\n\0]/.test(command)) throw new Error("运行时命令无效");
  const home = options.userHome ?? os.homedir();
  const directories = options.searchDirs ?? ["/opt/homebrew/bin", "/usr/local/bin", "/usr/bin", "/bin", path.join(home, ".local/bin"), path.join(home, ".volta/bin"), path.join(home, ".npm-global/bin")];
  const roots = [...new Set([...(options.pathValue ?? process.env.PATH ?? "").split(path.delimiter).filter((item) => path.isAbsolute(item)), ...directories])];
  // 相对可执行路径依赖当前目录，不能作为稳定的运行时探测结果。
  const candidates = path.isAbsolute(command) ? [command] : /[/\\]/.test(command) ? [] : roots.map((dir) => path.join(dir, command));
  for (const candidate of candidates) {
    const variants = process.platform === "win32" && !path.extname(candidate) ? [candidate, ...[".exe", ".cmd", ".bat", ".com"].map((ext) => candidate + ext)] : [candidate];
    for (const file of variants) {
      try {
        if (!(await stat(file)).isFile()) continue;
        await access(file, process.platform === "win32" ? constants.F_OK : constants.X_OK);
        return { available: true, resolvedPath: await realpath(file) };
      } catch {
        // 继续检查下一条 PATH，只读探测不执行命令。
      }
    }
  }
  return { available: false, message: "未检测到可执行运行时，请检查目标命令与 PATH" };
}

function timeoutValue(value: number | undefined, fallback: number): number {
  if (value === undefined) return fallback;
  if (!Number.isInteger(value) || value < 1 || value > 30_000) throw new Error("连接测试超时必须为 1～30000 毫秒");
  return value;
}

const initialize = () => JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "zhishu-connection-test", version: "2.4.0" } } });

/** 只能显式调用；调用方审阅并确认命令后才能设置 allowSpawn，结果不回显服务输出。 */
export async function testMcpConnection(definition: McpServerDefinition, envValues: Record<string, string> = {}, options: McpConnectionOptions = {}): Promise<McpConnectionResult> {
  assertMcpServerDefinition(definition);
  if (options.allowSpawn !== undefined && typeof options.allowSpawn !== "boolean") throw new Error("子进程确认参数无效");
  const runtime = definition.transport === "stdio" ? await checkStdioRuntime(definition.command!, options.runtime) : undefined;
  if (runtime && !runtime.available) return { status: "runtime_missing", message: runtime.message! };
  if (runtime && options.allowSpawn !== true) return { status: "confirmation_required", message: "测试将启动本机子进程，请先审阅命令并明确确认" };
  const values = checkedMcpEnvValues(definition, envValues);
  const environment = options.environment ?? process.env;
  const resolved = definition.credentialMode === "env_ref"
    ? Object.fromEntries(Object.entries(values).map(([key, ref]) => [key, environment[ref] ?? ""]))
    : values;
  if (definition.credentialMode === "env_ref" && Object.values(resolved).some((value) => !value)) return { status: "auth_failed", message: "引用的系统环境变量未设置，请在本机配置后重试" };
  if (definition.transport !== "stdio") {
    const timeoutMs = timeoutValue(options.timeoutMs, 6000);
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const headers = new Headers({ "Content-Type": "application/json", Accept: "application/json, text/event-stream" });
      for (const [key, value] of Object.entries(resolved)) {
        if (/[\r\n\0]/.test(value)) return { status: "auth_failed", message: "认证参数格式无效" };
        headers.set(key, definition.credentialMode === "env_ref" && key.toLowerCase() === "authorization" ? `Bearer ${value}` : value);
      }
      const deadline = new Promise<never>((_resolve, reject) => { timer = setTimeout(() => { controller.abort(); reject(new Error("timeout")); }, timeoutMs); });
      const response = await Promise.race([
        (options.fetch ?? globalThis.fetch)(definition.url!, { method: "POST", headers, body: initialize(), redirect: "error", credentials: "omit", signal: controller.signal }),
        deadline,
      ]);
      // 流式响应不能在探测完成后继续占用连接；不回传响应正文或认证挑战内容。
      void response.body?.cancel().catch(() => {});
      if (response.ok) return { status: "ok", message: "端点可达", httpStatus: response.status };
      if (response.status === 401 || response.status === 403) {
        const oauth = definition.authMode === "oauth_host" || /\b(?:Bearer|OAuth)\b/i.test(response.headers.get("www-authenticate") ?? "");
        return { status: oauth ? "oauth_required" : "auth_failed", message: oauth ? "端点可达 · 请在目标 IDE 中完成 OAuth 登录" : "端点可达 · 认证失败，请核对密钥或 Header", httpStatus: response.status };
      }
      return { status: "unreachable", message: "端点未接受 MCP 初始化请求", httpStatus: response.status };
    } catch {
      return { status: "unreachable", message: "端点不可达或连接超时" };
    } finally {
      if (timer) clearTimeout(timer);
      controller.abort();
    }
  }
  const timeoutMs = timeoutValue(options.timeoutMs, 5000);
  return new Promise<McpConnectionResult>((resolve) => {
    const grouped = process.platform !== "win32";
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(runtime!.resolvedPath!, definition.args ?? [], { shell: false, detached: grouped, windowsHide: true, env: { ...environment, ...resolved }, stdio: ["pipe", "pipe", "ignore"] });
    } catch { resolve({ status: "unreachable", message: "无法启动 MCP 子进程" }); return; }
    let finished = false;
    let closed = false;
    let cleaned = false;
    let finalResult: McpConnectionResult | undefined;
    let buffer = "";
    const settle = (): void => { if (closed && cleaned && finalResult) resolve(finalResult); };
    const kill = (signal: NodeJS.Signals): void => {
      try { if (grouped && child.pid) process.kill(-child.pid, signal); else child.kill(signal); } catch {
        // 进程已退出，无需再次终止。
      }
    };
    const finish = (result: McpConnectionResult): void => {
      if (finished) return;
      finished = true;
      finalResult = result;
      clearTimeout(timer);
      child.stdin?.destroy();
      child.stdout?.destroy();
      kill("SIGTERM");
      // 即使 npx 先退出，也要清理同组后代；等直接子进程关闭后才返回。
      setTimeout(() => { kill("SIGKILL"); cleaned = true; settle(); }, 150);
    };
    const timer = setTimeout(() => finish({ status: "unreachable", message: "MCP 子进程握手超时，已终止" }), timeoutMs);
    child.once("error", () => finish({ status: "unreachable", message: "无法启动 MCP 子进程" }));
    child.once("close", () => { closed = true; finish({ status: "unreachable", message: "MCP 子进程在握手前退出" }); settle(); });
    child.stdin?.on("error", () => finish({ status: "unreachable", message: "MCP 子进程输入已关闭" }));
    child.stdout?.on("error", () => finish({ status: "unreachable", message: "MCP 子进程输出已关闭" }));
    child.stdout?.on("data", (data: Buffer) => {
      buffer += data.toString("utf8");
      if (buffer.length > 64 * 1024) { finish({ status: "protocol_error", message: "MCP 响应超过测试上限，已终止" }); return; }
      let newline: number;
      while ((newline = buffer.indexOf("\n")) >= 0) {
        const line = buffer.slice(0, newline); buffer = buffer.slice(newline + 1);
        try {
          const response: unknown = JSON.parse(line);
          if (typeof response !== "object" || response === null || !("id" in response) || response.id !== 1 || !("jsonrpc" in response) || response.jsonrpc !== "2.0") continue;
          if ("result" in response || "error" in response) finish({ status: "error" in response ? "protocol_error" : "ok", message: "error" in response ? "MCP 初始化被拒绝" : "MCP 子进程握手成功，已终止" });
        } catch {
          // 忽略非 RPC 输出，保留上述大小限制且不回显原文。
        }
      }
    });
    child.stdin?.write(`${initialize()}\n`);
  });
}
