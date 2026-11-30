import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const require = createRequire(import.meta.url);
const {
  RULE_INSTALL_OPTIONS,
  countRuleInstallSelections,
  recommendedRuleSelection,
  ruleInstallOptionState,
  selectableProjectTargets,
  toggleRuleInstallOption,
} = require("../build/rule-selection.cjs");
const { DesktopOperations } = require("../build/operations.cjs");

const bundles = {
  "js-ts": ["javascript", "typescript", "project-docs/js-ts"],
  go: ["go", "project-docs/go"],
  java: ["java", "project-docs/java"],
  python: ["python", "project-docs/python"],
};

test("全栈安装项合并开发和文档，选择与取消不影响其他岗位", () => {
  assert.equal(RULE_INSTALL_OPTIONS.filter((option) => option.group === "fullstack").length, 4);
  for (const [id, packs] of Object.entries(bundles)) {
    const selected = toggleRuleInstallOption(["common", "ui-design"], id);
    assert.deepEqual(selected, ["common", "ui-design", ...packs]);
    assert.deepEqual(toggleRuleInstallOption(selected, id), ["common", "ui-design"]);
    assert.equal(new Set(selected).size, selected.length);
  }
});

test("部分旧配置显示混合状态，点击后成套选择，再点击整套取消", () => {
  const option = RULE_INSTALL_OPTIONS.find((item) => item.id === "js-ts");
  const previous = ["common", "javascript", "project-docs/js-ts"];
  assert.equal(ruleInstallOptionState(option, previous, new Set()), "mixed");
  const selected = toggleRuleInstallOption(previous, "js-ts");
  assert.equal(ruleInstallOptionState(option, selected, new Set()), true);
  assert.deepEqual(toggleRuleInstallOption(selected, "js-ts"), ["common"]);
  assert.deepEqual(previous, ["common", "javascript", "project-docs/js-ts"]);
});

test("由 TypeScript 依赖带入 JavaScript 的完整组合可一次取消", () => {
  const option = RULE_INSTALL_OPTIONS.find((item) => item.id === "js-ts");
  const selected = ["common", "typescript", "project-docs/js-ts"];
  assert.equal(ruleInstallOptionState(option, selected, new Set(["javascript"])), true);
  assert.deepEqual(toggleRuleInstallOption(selected, "js-ts"), ["common"]);
});

test("检测推荐补齐组合且过滤未知项，底部按安装项计数", () => {
  const recommended = recommendedRuleSelection(["common", "javascript", "unknown"]);
  assert.deepEqual(new Set(recommended), new Set(["common", ...bundles["js-ts"]]));
  assert.equal(countRuleInstallSelections(recommended), 2);
  assert.equal(countRuleInstallSelections(["go", "project-docs/go", "java", "project-docs/java", "custom"]), 3);
  assert.deepEqual(recommendedRuleSelection(["unknown"]), ["common"]);
});

test("工具选择仅保留三项；旧目标不进入隐藏选择，空结果默认 Codex", () => {
  assert.deepEqual(selectableProjectTargets(["codex", "cursor", "antigravity", "qoder", "trae", "workbuddy"]), ["codex", "antigravity", "trae"]);
  assert.deepEqual(selectableProjectTargets(["cursor", "qoder", "workbuddy"]), ["codex"]);
  assert.deepEqual(selectableProjectTargets(["trae", "trae"]), ["trae"]);
});

test("合并安装项经真实桌面事务一起预览、安装和校验开发及文档文件", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "zhishu-rule-options-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sourceRoot = path.resolve(import.meta.dirname, "../../..");
  const version = require("../../../package.json").version;
  for (const [id, packs] of Object.entries(bundles)) {
    await t.test(id, async () => {
      const project = path.join(root, id);
      await mkdir(project);
      const operations = new DesktopOperations(async () => ({
        snapshot: { root: sourceRoot, version, digest: `sha256:${"a".repeat(64)}`, commit: "b".repeat(40) },
        cleanup: async () => {},
      }));
      const preview = await operations.previewInstall(project, {
        rulepacks: toggleRuleInstallOption([], id),
        targets: selectableProjectTargets(["cursor", "codex"]),
        source: { type: "workspace", path: sourceRoot },
      });
      assert.deepEqual(preview.conflicts, []);
      for (const pack of packs) assert.ok(preview.changes.some((change) => change.path.startsWith(`.agent-rules/${pack}/`)), pack);
      await assert.rejects(readFile(path.join(project, "agent-rules.yaml")), { code: "ENOENT" });
      const installed = await operations.applyInstall(project);
      assert.equal(installed.valid, true);
      assert.deepEqual(installed.targets, ["codex"]);
      const lock = JSON.parse(await readFile(path.join(project, ".agent-rules.lock.json"), "utf8"));
      for (const pack of ["common", ...packs]) assert.equal(lock.rulepacks[pack], version);
      assert.equal(lock.rulepacks["js-ts"], undefined);
    });
  }
});
