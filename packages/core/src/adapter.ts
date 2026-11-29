import type { ProjectConfig } from "./types.js";

/** 目标工具负责描述自己的项目入口；核心只处理文件生命周期。 */
export interface TargetAdapter {
  id: string;
  /** Several tools can read the same project entry without duplicating rule files. */
  compatibleTargets?: readonly string[];
  /** Targets that use the primary, block-managed entry. Defaults to all compatible targets. */
  entryTargets?: readonly string[];
  entryFile: string;
  blockStart: string;
  blockEnd: string;
  renderManagedBlock(config: ProjectConfig, entries: Record<string, string>): string;
  /** Additional whole-file entries generated only for their selected target. */
  additionalEntries?: readonly {
    target: string;
    file: string;
    render(config: ProjectConfig, entries: Record<string, string>): string;
  }[];
}

export function assertTargetAdapter(adapter: TargetAdapter): void {
  if (!/^[a-z0-9][a-z0-9-]*$/.test(adapter.id)) {
    throw new Error(`目标工具 ID 不合法：${adapter.id}`);
  }
  if (adapter.compatibleTargets && (!adapter.compatibleTargets.includes(adapter.id) ||
    new Set(adapter.compatibleTargets).size !== adapter.compatibleTargets.length ||
    adapter.compatibleTargets.some((target) => !/^[a-z0-9][a-z0-9-]*$/.test(target)))) {
    throw new Error("目标工具兼容列表不合法");
  }
  const supported = adapter.compatibleTargets ?? [adapter.id];
  if (adapter.entryTargets && (new Set(adapter.entryTargets).size !== adapter.entryTargets.length ||
    adapter.entryTargets.some((target) => !supported.includes(target)))) {
    throw new Error("主入口目标工具列表不合法");
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(adapter.entryFile)) {
    throw new Error(`目标工具入口必须是工程根目录中的普通文件：${adapter.entryFile}`);
  }
  if (["agent-rules.yaml", ".agent-rules.lock.json"].includes(adapter.entryFile)) {
    throw new Error(`目标工具入口不能占用 AgentRuleKit 控制文件：${adapter.entryFile}`);
  }
  if (!adapter.blockStart || !adapter.blockEnd || adapter.blockStart === adapter.blockEnd) {
    throw new Error("目标工具受控区块边界不合法");
  }
  const entries = adapter.additionalEntries ?? [];
  if (new Set(entries.map((entry) => entry.target)).size !== entries.length ||
    new Set(entries.map((entry) => entry.file)).size !== entries.length ||
    entries.some((entry) => !supported.includes(entry.target) ||
      (adapter.entryTargets ?? supported).includes(entry.target) ||
      entry.file === adapter.entryFile ||
      !/^[a-z0-9.][a-z0-9._/-]*$/.test(entry.file) ||
      entry.file.split("/").some((segment) => !segment || segment === "." || segment === "..") ||
      entry.file.startsWith(".agent-rules/") ||
      ["agent-rules.yaml", ".agent-rules.lock.json"].includes(entry.file) ||
      typeof entry.render !== "function")) {
    throw new Error("附加入口配置不合法");
  }
}

function markerPositions(existing: string, adapter: TargetAdapter): { start: number; end: number; valid: boolean } {
  const start = existing.indexOf(adapter.blockStart);
  const end = existing.indexOf(adapter.blockEnd);
  const valid = (start < 0 && end < 0) || (
    start >= 0 && end > start &&
    existing.indexOf(adapter.blockStart, start + adapter.blockStart.length) < 0 &&
    existing.indexOf(adapter.blockEnd, end + adapter.blockEnd.length) < 0
  );
  return { start, end, valid };
}

export function extractManagedBlock(existing: string, adapter: TargetAdapter): string | undefined {
  const { start, end, valid } = markerPositions(existing, adapter);
  if (!valid || start < 0) return undefined;
  return existing.slice(start, end + adapter.blockEnd.length);
}

export function mergeManagedBlock(existing: string, block: string, adapter: TargetAdapter): string {
  const { start, end, valid } = markerPositions(existing, adapter);
  if (!valid) {
    throw new Error(`${adapter.entryFile} 包含边界不完整的 AgentRuleKit 受控区块`);
  }
  if (start !== -1) {
    const endOffset = end + adapter.blockEnd.length;
    return `${existing.slice(0, start)}${block}${existing.slice(endOffset)}`;
  }
  return existing ? `${existing}\n\n${block}\n` : `${block}\n`;
}
