import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
const source = await readFile(new URL("../../plugins/zhishu-ui-design/skills/ui-handoff-checklist/scripts/figma-audit.js", import.meta.url), "utf8");
async function audit({ page = "01_界面设计", section = "01_项目（M1-S01 · 列表与状态）", board = "M1-S01_项目列表", legacy = false } = {}) {
  const art = { id: "b", type: "FRAME", name: board, x: 0, y: 0, width: 1280, height: 771, absoluteBoundingBox: { x: 0, y: 0, width: 1280, height: 771 }, children: [], fills: [{ boundVariables: { color: {} } }] };
  const sec = { id: "s", type: "SECTION", name: section, x: 0, y: 0, width: 1400, height: 900, children: [art] };
  const p = { id: "p", type: "PAGE", name: page, loadAsync: async () => {}, children: [sec], findAll: () => [] };
  art.parent = sec; sec.parent = p;
  const code = legacy ? source.replace("legacyPageNames: []", `legacyPageNames: [${JSON.stringify(page)}]`) : source;
  return new (Object.getPrototypeOf(async function() {}).constructor)("figma", code)({ root: { children: [p] } });
}
test("设计审计实际检查 Page、Section、画板命名，已有命名例外须显式配置", async () => {
  const valid = await audit();
  assert.ok(!valid.errors.some(e => /NAME$/.test(e.code)));
  const extended = await audit({ page: "B01_界面设计", board: "PRJ-S100_项目列表" });
  assert.ok(!extended.errors.some(e => /NAME$/.test(e.code)));
  const invalid = await audit({ page: "02 界面设计", section: "项目", board: "01-A · 项目列表" });
  assert.ok(invalid.errors.some(e => e.code === "PAGE_NAME"));
  assert.ok(invalid.errors.some(e => e.code === "SECTION_NAME"));
  assert.ok(invalid.errors.some(e => e.code === "ARTBOARD_NAME"));
  const exception = await audit({ page: "02 界面设计", legacy: true });
  assert.ok(!exception.errors.some(e => e.code === "PAGE_NAME"));
});
