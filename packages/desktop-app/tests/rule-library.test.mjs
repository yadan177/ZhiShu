import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, mkdir, realpath, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import test from "node:test";
const { RuleLibrary } = createRequire(import.meta.url)("../build/rule-library.cjs");
const digest = (value) => `sha256:${createHash("sha256").update(value).digest("hex")}`;
const commit = "a".repeat(40), tree = "b".repeat(40);
const targetPath = "rulepacks/common/entry.md";
async function fixture(options = {}) {
  const state = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-library-")));
  const calls = []; let prCreated = false;
  const run = async (bin, args) => {
    calls.push({ bin, args });
    if (bin === "git") {
      if (args[0] === "clone") { const root = args.at(-1); await mkdir(path.join(root, "rulepacks/common"), { recursive: true }); await writeFile(path.join(root, targetPath), "# Rule\n\n## Scope\n- before\n"); return ""; }
      if (args.includes("ls-remote")) return `${options.changedMain ? "c".repeat(40) : commit}\trefs/heads/main`;
      if (args.includes("HEAD^{tree}")) return tree;
      if (args.includes("rev-parse")) return commit;
      if (args.includes("status")) return "";
    }
    if (args[0] === "auth") { if (options.authFailure) throw new Error("not logged in"); return ""; }
    if (args[0] === "pr" && args[1] === "list") return JSON.stringify(prCreated || options.existing ? [{ url: "https://github.com/yadan177/ZhiShu/pull/123", number: 123, state: "OPEN" }] : []);
    if (args[0] === "pr" && args[1] === "create") { prCreated = true; if (options.lostResponse) throw new Error("timeout after creating PR"); return "https://github.com/yadan177/ZhiShu/pull/123"; }
    if (args[0] === "repo" && args[1] === "fork") return "";
    if (args[0] === "api") {
      if (args[1] === "user") return "contributor";
      if (args.includes(".permissions.push")) return options.fork ? "false" : "true";
      if (args.includes(".parent.full_name")) return "yadan177/ZhiShu";
      if (args[1].includes("git/ref/heads")) throw new Error("404");
      if (args.includes("--input")) {
        const body = JSON.parse(await readFile(args[args.indexOf("--input") + 1], "utf8"));
        if (args[1].endsWith("git/trees")) { assert.equal(body.base_tree, tree); assert.deepEqual(body.tree.map((item) => item.path), [targetPath]); return JSON.stringify({ sha: "d".repeat(40) }); }
        if (args[1].endsWith("git/commits")) { assert.deepEqual(body.parents, [commit]); return JSON.stringify({ sha: "e".repeat(40) }); }
        if (args[1].endsWith("git/refs")) { assert.ok(body.ref.startsWith("refs/heads/zhishu/")); return "{}"; }
      }
    }
    throw new Error(`unexpected command ${bin} ${args.join(" ")}`);
  };
  const library = new RuleLibrary(state, run);
  const target = await library.target();
  const beforeContent = await readFile(path.join(target.root, targetPath), "utf8");
  const afterContent = beforeContent + "- after\n";
  const preview = { token: "preview-token", proposalId: "proposal-1", targetSource: target, targetPath, targetFilePath: path.join(target.root, targetPath), title: "验证后的通用经验", beforeContent, afterContent, beforeDigest: digest(beforeContent), afterDigest: digest(afterContent), conflicts: [] };
  return { state, library, preview, calls };
}
test("单库贡献：独立基线、正确 tree、Fork 与 PR，不改本地规则或自动合并", async () => {
  const f = await fixture({ fork: true });
  try {
    const result = await f.library.submit(f.preview);
    assert.equal(result.number, 123);
    assert.equal((await f.library.findContribution("proposal-1")).number, 123);
    assert.equal(await readFile(f.preview.targetFilePath, "utf8"), f.preview.beforeContent);
    assert.ok(f.calls.some((c) => c.args[0] === "repo" && c.args[1] === "fork"));
    assert.ok(f.calls.some((c) => c.args.includes("repos/contributor/ZhiShu/git/trees")));
    assert.ok(!f.calls.some((c) => c.args.includes("merge") || c.args.includes("reset") || c.args.includes("push")));
  } finally { await rm(f.state, { recursive: true, force: true }); }
});
test("单库贡献：远端 main 漂移、未登录及预览后本地变化均在远端写入前阻断", async () => {
  for (const options of [{ changedMain: true }, { authFailure: true }, { drift: true }]) {
    const f = await fixture(options);
    try {
      if (options.drift) await writeFile(f.preview.targetFilePath, "changed");
      await assert.rejects(f.library.submit(f.preview));
      assert.ok(!f.calls.some((c) => c.args.includes("POST")));
    } finally { await rm(f.state, { recursive: true, force: true }); }
  }
});
test("单库贡献：创建 PR 后响应丢失，重试先查询而不创建重复 PR", async () => {
  const f = await fixture({ lostResponse: true });
  try {
    await assert.rejects(f.library.submit(f.preview), /timeout/);
    const postCount = f.calls.filter((c) => c.args.includes("POST")).length;
    assert.equal((await f.library.submit(f.preview)).number, 123);
    assert.equal(f.calls.filter((c) => c.args[0] === "pr" && c.args[1] === "create").length, 1);
    assert.equal(f.calls.filter((c) => c.args.includes("POST")).length, postCount);
  } finally { await rm(f.state, { recursive: true, force: true }); }
});
