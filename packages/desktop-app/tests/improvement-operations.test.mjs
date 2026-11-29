import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
const require = createRequire(import.meta.url);
const { ImprovementOperations } = require("../build/improvement-operations.cjs");
const { parseReview } = require("../build/evolution-reviewer.cjs");
const { ImprovementStore } = await import("../../core/dist/index.js");
const input = { title: "规则与技能一致", problem: "同一经验同时更新规则和技能", evidence: [{ sourceLabel: "开发实测", summary: "用户纠正了遗漏的同步范围" }], changes: [
  { targetPath: "rulepacks/common/entry.md", targetKind: "rule", operation: "add-item", anchorHeading: "## 准则", afterSnippet: "- 有变更时同步相关消费者。" },
  { targetPath: "plugins/demo/skills/demo/SKILL.md", targetKind: "skill", operation: "add-item", anchorHeading: "## 步骤", afterSnippet: "- 检查规则与文档的一致性。" },
] };
const report = () => ({ summary: "已按关联关系核对", ready: true, issues: [], coverage: ["rules", "skills", "indexes", "docs"].map((area) => ({ area, paths: ["README.md"], reason: "检查了实际文件，无额外变更" })) });
const pr = { url: "https://github.com/yadan177/ZhiShu/pull/23", number: 23, branch: "zhishu/improvement-imp-" + "a".repeat(24), destination: "yadan177/ZhiShu", head: "a".repeat(40), state: "OPEN" };
async function fixture(options = {}) {
  const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-improvement-")));
  const workspace = path.join(root, "workspace"); await mkdir(workspace); await writeFile(path.join(workspace, "README.md"), "# Readme\n");
  const published = [], modes = [];
  let finalFiles = [{ path: "rulepacks/common/entry.md", before: "before", after: "draft" }];
  const library = { prepare: async () => ({ workspace, baseCommit: "b".repeat(40) }), files: async () => structuredClone(finalFiles), publish: async (item, files, ready) => { published.push({ id: item.id, files, ready, pr: item.pr }); return { ...pr, branch: `zhishu/improvement-${item.id}`, head: ready ? "c".repeat(40) : pr.head }; }, refresh: async (current) => ({ ...current, state: options.merged ? "MERGED" : "OPEN", head: options.changedHead ? "d".repeat(40) : current.head }) };
  const runner = { inspect: async () => ({ available: !options.unavailable, label: "test", detail: "fixture" }), run: async (item, mode, signal) => { modes.push(mode); if (options.wait) await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true })); signal.throwIfAborted(); if (mode === "synchronize") finalFiles.push({ path: "README.md", before: "a", after: "b" }); if (mode === "verify" && options.mutates) finalFiles[0].after = "changed"; return options.blockingReview && mode === "synchronize" || options.verificationFails && mode === "verify" ? { ...report(), ready: false, issues: ["存在内容矛盾"] } : report(); } };
  const checker = async () => [{ name: "真实内容检查替身", passed: !options.checkFails, detail: "fixture" }];
  const operations = new ImprovementOperations(root, library, runner, checker, () => {}, () => !options.blockedUpdate);
  const { item } = await operations.store.capture(input, options.queued);
  return { root, item, operations, published, modes };
}
async function settle(ops) { const deadline = Date.now() + 3000; while (ops.running && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5)); assert.equal(ops.running, false); }
test("同一主题多文件：初稿 PR → 独立写审核 → 内容检查 → 只读复核 → 更新同一 PR", async () => {
  const f = await fixture(); try {
    await f.operations.start(f.item.id); await settle(f.operations);
    const item = await f.operations.store.get(f.item.id);
    assert.equal(item.status, "ready"); assert.equal(item.files.length, 2); assert.deepEqual(f.modes, ["synchronize", "verify"]);
    assert.equal(f.published.length, 2); assert.equal(f.published[1].pr.number, f.published[0].pr?.number ?? 23); assert.equal(item.pr.number, 23);
    assert.deepEqual(f.published.map((p) => p.ready), [false, true]);
  } finally { await rm(f.root, { recursive: true, force: true }); }
});
test("内容检查失败保留初稿，不发布 AI 自评通过的最终内容", async () => {
  const f = await fixture({ checkFails: true }); try { await f.operations.start(f.item.id); await settle(f.operations); const item = await f.operations.store.get(f.item.id); assert.equal(item.status, "needs-input"); assert.equal(item.pr.number, 23); assert.equal(f.published.length, 1); assert.deepEqual(f.modes, ["synchronize"]); } finally { await rm(f.root, { recursive: true, force: true }); }
});
test("只读复核期间变更失效、执行器缺失、取消均不伪造通过", async () => {
  for (const option of [{ mutates: true }, { unavailable: true }, { wait: true }]) { const f = await fixture(option); try { await f.operations.start(f.item.id); if (option.wait) { while (!f.modes.length) await new Promise((r) => setTimeout(r, 5)); await f.operations.cancel(f.item.id); } await settle(f.operations); assert.equal((await f.operations.store.get(f.item.id)).status, "needs-input"); assert.ok(f.published.length <= 1); } finally { await rm(f.root, { recursive: true, force: true }); } }
});
test("重启中断后不自动重放，外部 PR 更新使本地结论失效；合并可查询", async () => {
  const f = await fixture({ changedHead: true }); try { await f.operations.store.update(f.item.id, { status: "reviewing", pr }); await f.operations.initialize(); assert.equal((await f.operations.store.get(f.item.id)).status, "needs-input"); const item = await f.operations.refresh(f.item.id); assert.equal(item.status, "needs-input"); assert.equal(item.pr.head, pr.head); assert.match(item.error, /其他操作更新/); } finally { await rm(f.root, { recursive: true, force: true }); }
  const m = await fixture({ merged: true }); try { await m.operations.store.update(m.item.id, { pr }); assert.equal((await m.operations.refresh(m.item.id)).status, "merged"); } finally { await rm(m.root, { recursive: true, force: true }); }
});
test("不信任 JSON 中的授权与审核结果，重复捕获不重复排队，敏感数据/路径被拒绝", async () => {
  const f = await fixture(); try {
    const store = new ImprovementStore(f.root);
    const captured = await store.capture({ ...input, title: "另一个主题", status: "ready", pr, autoSubmit: true }); assert.equal(captured.item.status, "draft"); assert.equal(captured.item.pr, undefined);
    const duplicate = await store.capture(input, true); assert.equal(duplicate.duplicate, true); assert.equal(duplicate.item.status, "draft");
    await assert.rejects(store.capture({ ...input, changes: [{ ...input.changes[0], targetPath: "rulepacks/../../.git/config" }] }));
    await assert.rejects(store.capture({ ...input, problem: "内部目录 /Users/alice/private/work" }));
    await assert.rejects(store.capture({ ...input, changes: [{ ...input.changes[0], afterSnippet: "- 读取 /Users/alice/private/settings.json" }] }));
    const file = path.join(f.root, "import.json"); await writeFile(file, JSON.stringify({ ...input, title: "导入", status: "queued" })); assert.equal((await store.importFile(file)).item.status, "draft");
  } finally { await rm(f.root, { recursive: true, force: true }); }
});
test("审核报告必须有四类真实范围，不能一面通过一面留下问题", () => {
  assert.deepEqual(parseReview(report()), report());
  assert.throws(() => parseReview({ ...report(), coverage: report().coverage.slice(0, 3) }));
  assert.throws(() => parseReview({ ...report(), issues: ["缺少规则同步"] }));
  assert.throws(() => parseReview({ ...report(), coverage: report().coverage.map((c) => ({ ...c, paths: ["../private"] })) }));
});


test("AI 阻断问题保留需要处理状态，安全修订与报告更新同一 Draft PR", async () => {
  for (const option of [{ blockingReview: true }, { verificationFails: true }]) {
    const f = await fixture(option); try { await f.operations.start(f.item.id); await settle(f.operations); const item = await f.operations.store.get(f.item.id); assert.equal(item.status, "needs-input"); assert.equal(f.published.length, 2); assert.equal(f.published[1].ready, false); assert.equal(f.published[1].pr.number, 23); } finally { await rm(f.root, { recursive: true, force: true }); }
  }
});
test("应用更新期间队列不启动，解除后才处理明确排队的包", async () => {
  const options = { queued: true, blockedUpdate: true }, f = await fixture(options);
  try { await f.operations.drain(); assert.equal(f.operations.running, false); assert.equal((await f.operations.store.get(f.item.id)).status, "queued"); await assert.rejects(f.operations.start(f.item.id), /安装应用更新/); options.blockedUpdate = false; await f.operations.drain(); await settle(f.operations); assert.equal((await f.operations.store.get(f.item.id)).status, "ready"); } finally { await rm(f.root, { recursive: true, force: true }); }
});
