import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import test from "node:test";

const exec = promisify(execFile);
test("沉淀入口生成器兼容 Windows 换行，仍拦截实际正文漂移", async (t) => {
  const root = await mkdtemp(path.join(os.tmpdir(), "zhishu-capture-eol-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const script = path.join(root, "scripts/generate-evolution-skills.mjs");
  const icon = path.join(root, "plugins/zhishu-fullstack-dev/skills/fs-evolution-capture/assets/icon.svg");
  await mkdir(path.dirname(script), { recursive: true });
  await mkdir(path.dirname(icon), { recursive: true });
  await mkdir(path.join(root, "workflows"));
  await writeFile(script, await readFile(new URL("../generate-evolution-skills.mjs", import.meta.url)));
  await writeFile(path.join(root, "package.json"), JSON.stringify({ version: "2.2.0", type: "module" }));
  await writeFile(path.join(root, "workflows/evolution-capture.md"), "# 开发经验沉淀\r\n\n按证据提炼可复用规范。\r\n");
  await writeFile(icon, "<svg>\r\n</svg>\n");
  await exec(process.execPath, [script]);
  const roles = [["product-pm", "pm"], ["ui-design", "ui"], ["3d-art", "art3d"], ["ta-vfx", "ta"], ["unity-dev", "unity"], ["fullstack-dev", "fs"]];
  for (const [role, prefix] of roles) for (const file of ["SKILL.md", "agents/openai.yaml"]) {
    const target = path.join(root, `plugins/zhishu-${role}/skills/${prefix}-evolution-capture`, file);
    await writeFile(target, (await readFile(target, "utf8")).replace(/\r?\n/g, "\r\n"));
  }
  await exec(process.execPath, [script, "--check"]);
  const target = path.join(root, "plugins/zhishu-product-pm/skills/pm-evolution-capture/SKILL.md");
  await writeFile(target, `${await readFile(target, "utf8")}\r\n错误的旧内容\r\n`);
  await assert.rejects(exec(process.execPath, [script, "--check"]), /沉淀 Skill 已过期/);
});
