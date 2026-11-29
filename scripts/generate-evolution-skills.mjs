import assert from "node:assert/strict";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const check = process.argv.includes("--check");
const version = JSON.parse(await readFile(path.join(root, "package.json"), "utf8")).version;
const body = (await readFile(path.join(root, "workflows/evolution-capture.md"), "utf8")).replace(/\r\n/g, "\n");
const icon = await readFile(path.join(root, "plugins/zhishu-fullstack-dev/skills/fs-evolution-capture/assets/icon.svg"));
const roles = [["product-pm", "pm"], ["ui-design", "ui"], ["3d-art", "art3d"], ["ta-vfx", "ta"], ["unity-dev", "unity"], ["fullstack-dev", "fs"]];
for (const [role, prefix] of roles) {
  const name = `${prefix}-evolution-capture`, dir = path.join(root, `plugins/zhishu-${role}/skills/${name}`);
  const files = {
    "SKILL.md": `---\nname: ${name}\ndescription: 用户要求把现有规则或 Skill 的不足、完善建议及可复用开发经验沉淀到智枢时，核对最新原文，说明不足、完善理由与实际修改，形成一个主题的多文件改进包；按用户授权保存草稿或排队创建 PR，交由独立 AI 审核同步和人工合并。\nmetadata:\n  title: 开发经验沉淀\n  version: "${version}"\n  role: ${role}\n  rulepacks:\n    - common\n---\n\n<!-- 由 workflows/evolution-capture.md 生成；修改来源后运行 scripts/generate-evolution-skills.mjs。 -->\n\n${body}`,
    "agents/openai.yaml": 'interface:\n  display_name: "开发经验沉淀"\n  short_description: "形成多文件改进包，独立 AI 审核同步后由用户审阅 PR"\n  icon_small: "./assets/icon.svg"\n  icon_large: "./assets/icon.svg"\n  brand_color: "#1D4ED8"\n',
    "assets/icon.svg": icon,
  };
  for (const [file, content] of Object.entries(files)) {
    const target = path.join(dir, file);
    if (check) {
      const actual = await readFile(target);
      // Git 在 Windows 检出文本时可能转换为 CRLF；只归一化文本换行，图标仍逐字节核对。
      if (typeof content === "string") assert.equal(actual.toString("utf8").replace(/\r\n/g, "\n"), content, `沉淀 Skill 已过期：${name}/${file}`);
      else assert.deepEqual(actual, content, `沉淀 Skill 已过期：${name}/${file}`);
    }
    else { await mkdir(path.dirname(target), { recursive: true }); await writeFile(target, content); }
  }
}
console.log(`6 个岗位沉淀入口${check ? "已同步" : "已生成"}`);
