import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile, symlink } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
const { ImprovementLibrary } = createRequire(import.meta.url)("../build/improvement-library.cjs");
const exec = promisify(execFile);
const git = async (root, args) => (await exec("git", ["-C", root, ...args])).stdout.trim();
async function fixture(options = {}) {
 const root = await realpath(await mkdtemp(path.join(os.tmpdir(), "zhishu-improvement-git-"))), source = path.join(root, "source"), owned = path.join(root, "owned");
 await mkdir(path.join(source, "rulepacks/common"), { recursive: true });
 await mkdir(path.join(source, "plugins/demo/skills/demo/assets"), { recursive: true });
 await writeFile(path.join(source, "plugins/demo/skills/demo/assets/icon.svg"), '<svg xmlns="http://www.w3.org/2000/svg"></svg>\n');
 await writeFile(path.join(source, "rulepacks/common/entry.md"), "# Common\n\n## 准则\n- 原条款。\n"); await writeFile(path.join(source, "README.md"), "# 原文\n\n保持末尾空格  \n\n");
 await git(source, ["init", "-b", "main"]); await git(source, ["add", "."]); await git(source, ["-c", "user.name=fixture", "-c", "user.email=fixture@example.com", "commit", "-m", "fixture"]);
 const base = await git(source, ["rev-parse", "HEAD"]), baseTree = await git(source, ["rev-parse", "HEAD^{tree}"]);
 let remote, treeSha, currentTree, prCreated = false, counter = 1; const calls = [], commits = new Map();
 const run = async (bin, args, raw = false) => {
   calls.push({ bin, args });
   if (bin === "git") { if (args[0] === "ls-remote") return `${base}\trefs/heads/main`; const { stdout } = await exec("git", args); return raw ? stdout : stdout.trim(); }
   if (args[0] === "auth") return "";
   if (args[0] === "pr" && args[1] === "create") { assert.ok(args.includes("--draft")); prCreated = true; if (options.lostResponse) { options.lostResponse = false; throw new Error("timeout after create"); } return ""; }
   if (args[0] === "pr" && args[1] === "edit") return "";
   if (args[0] === "api") {
     if (args[1].includes("/pulls?")) { assert.ok(args[1].includes("head=yadan177%3Azhishu%2Fimprovement-")); return JSON.stringify(prCreated ? [{ html_url: "https://github.com/yadan177/ZhiShu/pull/29", number: 29, state: "open", head: { sha: remote } }] : []); }
     if (args[1] === "user") return "yadan177";
     if (args.includes(".permissions.push")) return "true";
     if (args[1].includes("git/ref/heads/")) { if (!remote) throw new Error("404"); return remote; }
     if (args[1].includes("git/commits/") && !args.includes("--input")) return JSON.stringify(commits.get(remote));
     if (args.includes("--input")) {
       const payload = JSON.parse(await readFile(args[args.indexOf("--input") + 1], "utf8"));
       if (args[1].endsWith("/git/trees")) { assert.equal(payload.base_tree, baseTree); currentTree = payload.tree; treeSha = createHash("sha1").update(JSON.stringify(payload.tree)).digest("hex"); return JSON.stringify({ sha: treeSha }); }
       if (args[1].endsWith("/git/commits")) { const sha = String(counter++).padStart(40, "0"); assert.deepEqual(payload.parents, [remote ?? base]); commits.set(sha, { tree: { sha: payload.tree }, parents: payload.parents.map((sha) => ({ sha })) }); return JSON.stringify({ sha }); }
       if (args[1].endsWith("/git/refs") || args[1].includes("/git/refs/heads/")) { if (remote) assert.equal(payload.force, false); remote = payload.sha; return "{}"; }
     }
   }
   throw new Error(`unexpected ${bin} ${args.join(" ")}`);
 };
 const library = new ImprovementLibrary(owned, { target: async () => ({ root: source }) }, run);
 const item = { schemaVersion: 1, id: "imp-" + "e".repeat(24), title: "关联同步", problem: "规则和说明一致", evidence: [{ sourceLabel: "实测", summary: "已验证" }], changes: [{ targetPath: "rulepacks/common/entry.md", targetKind: "rule", operation: "add-item", anchorHeading: "## 准则", afterSnippet: "- 新条款。" }] };
 return { root, source, library, item, calls, latestTree: () => currentTree, alterRemote: () => { remote = "f".repeat(40); commits.set(remote, { tree: { sha: "d".repeat(40) } }); } };
}
test("真实 Git 隔离副本、多文件差异、正确 base tree、同 PR 快进更新且保留原文空白", async () => {
 const f = await fixture(); try {
  const item = { ...f.item, ...await f.library.prepare(f.item) };
  const first = await f.library.files(item.workspace, item.baseCommit); assert.equal(first.length, 1);
  const initial = await f.library.publish(item, first, false); item.pr = initial;
  await writeFile(path.join(item.workspace, "README.md"), "# 整体同步\n\n");
  const final = await f.library.files(item.workspace, item.baseCommit); assert.equal(final.length, 2); assert.equal(final.find((x) => x.path === "README.md").before, "# 原文\n\n保持末尾空格  \n\n");
  const result = await f.library.publish(item, final, true); assert.equal(result.number, initial.number); assert.equal(result.branch, initial.branch);
  assert.equal(f.calls.filter((c) => c.args[0] === "pr" && c.args[1] === "create").length, 1);
  assert.equal(f.latestTree().length, 2); assert.ok(f.calls.some((c) => c.args.includes("PATCH")));
  assert.match(await readFile(path.join(f.source, "rulepacks/common/entry.md"), "utf8"), /原条款/); assert.doesNotMatch(await readFile(path.join(f.source, "rulepacks/common/entry.md"), "utf8"), /新条款/);
 } finally { await rm(f.root, { recursive: true, force: true }); }
});
test("创建 PR 响应丢失后先查询，同一树不重复提交或重复创建", async () => {
 const f = await fixture({ lostResponse: true }); try { const item = { ...f.item, ...await f.library.prepare(f.item) }, files = await f.library.files(item.workspace, item.baseCommit); await assert.rejects(f.library.publish(item, files, false), /timeout/); assert.equal((await f.library.publish(item, files, false)).number, 29); assert.equal(f.calls.filter((c) => c.args[1] === "create").length, 1); assert.equal(f.calls.filter((c) => c.args[1]?.endsWith("/git/commits") && c.args.includes("POST")).length, 1); } finally { await rm(f.root, { recursive: true, force: true }); }
});
test("外部 PR 变更、AI 越界与符号链接被拦截", async () => {
 const f = await fixture(); try {
  const item = { ...f.item, ...await f.library.prepare(f.item) }; item.pr = await f.library.publish(item, await f.library.files(item.workspace, item.baseCommit), false);
  await writeFile(path.join(item.workspace, "README.md"), "# 新说明\n"); f.alterRemote(); await assert.rejects(f.library.publish(item, await f.library.files(item.workspace, item.baseCommit), true), /其他修改/);
  await mkdir(path.join(item.workspace, "packages")); await writeFile(path.join(item.workspace, "packages/malicious.ts"), "danger"); await assert.rejects(f.library.files(item.workspace, item.baseCommit), /共享内容范围/);
  await rm(path.join(item.workspace, "packages"), { recursive: true }); await rm(path.join(item.workspace, "README.md")); await symlink(path.join(f.source, "README.md"), path.join(item.workspace, "README.md")); await assert.rejects(f.library.files(item.workspace, item.baseCommit), /类型/);
 } finally { await rm(f.root, { recursive: true, force: true }); }
});

test("新 Skill 图标允许原样复用基线图标，拒绝新增任意 SVG", async () => {
 const f = await fixture(); try {
  const item = { ...f.item, ...await f.library.prepare(f.item) };
  const target = path.join(item.workspace, "plugins/demo/skills/new/assets/icon.svg"); await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, await readFile(path.join(f.source, "plugins/demo/skills/demo/assets/icon.svg")));
  assert.equal((await f.library.files(item.workspace, item.baseCommit)).length, 2);
  await writeFile(target, '<svg><script>untrusted</script></svg>'); await assert.rejects(f.library.files(item.workspace, item.baseCommit), /原样复用/);
 } finally { await rm(f.root, { recursive: true, force: true }); }
});
