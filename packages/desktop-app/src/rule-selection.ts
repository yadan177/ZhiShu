import { PLATFORM_LIST, RULEPACK_BY_ID, RULEPACK_CATALOG, resolveImplicitDependencies, type RulePackGroupId } from "./copy";
import type { PlatformChoice } from "./types";

export interface RuleInstallOption {
  id: string;
  name: string;
  group: RulePackGroupId;
  rulepacks: readonly string[];
}

const FULLSTACK_OPTIONS: readonly RuleInstallOption[] = [
  { id: "js-ts", name: "JavaScript / TypeScript 规则", group: "fullstack", rulepacks: ["javascript", "typescript", "project-docs/js-ts"] },
  { id: "go", name: "Go 规则", group: "fullstack", rulepacks: ["go", "project-docs/go"] },
  { id: "java", name: "Java 规则", group: "fullstack", rulepacks: ["java", "project-docs/java"] },
  { id: "python", name: "Python 规则", group: "fullstack", rulepacks: ["python", "project-docs/python"] },
];

// These are installation choices, not new rulepack IDs. IPC/configs retain the real IDs.
const bundledPacks = new Set(FULLSTACK_OPTIONS.flatMap((option) => option.rulepacks));
export const RULE_INSTALL_OPTIONS: readonly RuleInstallOption[] = RULEPACK_CATALOG.flatMap((pack) => {
  const bundle = FULLSTACK_OPTIONS.find((option) => option.rulepacks[0] === pack.id);
  if (bundle) return [bundle];
  if (bundledPacks.has(pack.id)) return [];
  return [{ id: pack.id, name: pack.name, group: pack.group, rulepacks: [pack.id] }];
});

export function ruleInstallOptionState(
  option: Pick<RuleInstallOption, "rulepacks">,
  selected: readonly string[],
  implicit: ReadonlySet<string>,
): boolean | "mixed" {
  const count = option.rulepacks.filter((id) => selected.includes(id) || implicit.has(id)).length;
  return count === option.rulepacks.length ? true : count > 0 ? "mixed" : false;
}

/** Mixed legacy selections become complete on click; a complete selected choice clears together. */
export function toggleRuleInstallOption(selected: readonly string[], optionId: string): string[] {
  const option = RULE_INSTALL_OPTIONS.find((item) => item.id === optionId);
  if (!option) return [...selected];
  const complete = option.rulepacks.some((id) => selected.includes(id)) &&
    ruleInstallOptionState(option, selected, resolveImplicitDependencies(selected)) === true;
  return complete
    ? selected.filter((id) => !option.rulepacks.includes(id))
    : [...new Set([...selected, ...option.rulepacks])];
}

/** Expand detection recommendations only; opening an installed project must not add missing packs. */
export function recommendedRuleSelection(recommended: readonly string[]): string[] {
  const selected = recommended.filter((id) => Boolean(RULEPACK_BY_ID[id]));
  const expanded = FULLSTACK_OPTIONS.filter((option) => option.rulepacks.some((id) => selected.includes(id)))
    .flatMap((option) => option.rulepacks);
  const result = [...new Set([...selected, ...expanded])];
  return result.length ? result : ["common"];
}

export function countRuleInstallSelections(selected: readonly string[]): number {
  const known = RULE_INSTALL_OPTIONS.filter((option) => option.rulepacks.some((id) => selected.includes(id))).length;
  const extra = new Set(selected.filter((id) => !RULEPACK_BY_ID[id])).size;
  return known + extra;
}

/** Removed desktop choices remain readable in legacy configs and CLI; never submit hidden selections. */
export function selectableProjectTargets(targets: readonly PlatformChoice[]): PlatformChoice[] {
  const allowed = new Set(PLATFORM_LIST.map((item) => item.id));
  const visible = [...new Set(targets.filter((target) => allowed.has(target)))];
  return visible.length ? visible : ["codex"];
}
