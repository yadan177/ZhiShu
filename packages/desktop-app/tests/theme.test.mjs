import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { loadRendererModule } from "./renderer-logic-helper.mjs";

const { createThemeController, parseThemeMode, resolveTheme, THEME_STORAGE_KEY } = await loadRendererModule("theme.ts");
function fixture(value = null, dark = false) {
  let stored = value;
  const media = new EventTarget(); media.matches = dark;
  const root = { style: {}, setAttribute(key, value) { this[key] = value; } };
  const storage = { getItem: () => stored, setItem(_key, value) { stored = value; } };
  let storageListener;
  const controller = createThemeController({ media, root, storage, listenStorage(listener) { storageListener = listener; return () => { storageListener = undefined; }; } });
  return { controller, root, storage, get stored() { return stored; }, get listening() { return Boolean(storageListener); }, system(dark) { media.matches = dark; media.dispatchEvent(new Event("change")); }, remote(value, key = THEME_STORAGE_KEY, area = storage) { stored = value; storageListener?.({ key, storageArea: area }); } };
}

test("主题默认跟随系统，实时更新 data-theme 与 color-scheme", () => {
  const f = fixture(null, true);
  assert.equal(f.controller.getMode(), "system"); assert.equal(f.root["data-theme"], "dark"); assert.equal(f.root.style.colorScheme, "dark");
  f.system(false); assert.equal(f.root["data-theme"], "light");
  assert.equal(resolveTheme("light", true), "light"); assert.equal(parseThemeMode("invalid"), "system");
  f.controller.dispose();
});

test("显式切换持久化并优先于系统，恢复 system 后再次联动", () => {
  const f = fixture("dark"); let changes = 0;
  const unsubscribe = f.controller.subscribe(() => changes++);
  f.controller.setMode("light"); assert.equal(f.stored, "light"); assert.equal(f.root.style.colorScheme, "light");
  f.system(true); assert.equal(f.root["data-theme"], "light"); assert.equal(changes, 1);
  f.controller.setMode("system"); assert.equal(f.stored, "system"); assert.equal(f.root["data-theme"], "dark");
  unsubscribe(); f.controller.dispose();
  f.system(false); assert.equal(f.root["data-theme"], "dark"); assert.equal(f.listening, false);
});

test("主窗与文档副窗通过 storage 同步，忽略其他键和 sessionStorage；clear 恢复系统", () => {
  const f = fixture("light", true);
  f.remote("dark"); assert.equal(f.controller.getMode(), "dark"); assert.equal(f.root["data-theme"], "dark");
  f.remote("light", "other"); assert.equal(f.controller.getMode(), "dark");
  f.remote("light", THEME_STORAGE_KEY, {}); assert.equal(f.controller.getMode(), "dark");
  f.remote(null, null); assert.equal(f.controller.getMode(), "system"); assert.equal(f.root.style.colorScheme, "dark");
  f.remote("corrupt"); assert.equal(f.controller.getMode(), "system"); f.controller.dispose();
});

test("存储不可用时仍应用和切换主题", () => {
  const root = { style: {}, setAttribute(key, value) { this[key] = value; } };
  const media = new EventTarget(); media.matches = false;
  const controller = createThemeController({ root, media, storage: { getItem() { throw new Error("denied"); }, setItem() { throw new Error("denied"); } }, listenStorage: () => () => {} });
  assert.equal(controller.getMode(), "system"); controller.setMode("dark"); assert.equal(root["data-theme"], "dark"); controller.dispose();
});

test("CSS 两模均定义指定的 34 个语义值，兼容别名无固定白底", async () => {
  const css = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");
  const names = "bg-canvas bg-rail bg-surface bg-elevated bg-subtle bg-selected bg-rail-active border-subtle border-default border-rail border-brand text-primary text-secondary text-muted text-inverse text-rail text-rail-active brand-primary brand-accent brand-soft-bg brand-soft-fg status-success-bg status-success-fg status-success-bd status-warning-bg status-warning-fg status-warning-bd status-danger-bg status-danger-fg status-danger-bd status-danger-solid status-org-bg status-org-fg status-org-bd".split(" ");
  const values = [
    "#F6F7F9 #EDF2F8 #FFFFFF #FAFBFD #F1F3F6 #EEF5FF #FFFFFF #EAECEF #DCE1E8 #E4E7EC #93C5FD #0F172A #475569 #64748B #FFFFFF #525C6E #0F172A #1668E8 #0284C7 #EFF6FF #1668E8 #ECFDF3 #15803D #BBF7D0 #FFF7ED #C2410C #FED7AA #FEF2F2 #B91C1C #FECACA #DC2626 #F5F3FF #6D28D9 #DDD6FE",
    "#0B0F17 #070A10 #121826 #182032 #1C263B #132645 #1A253D #1E293B #2A374E #182132 #2563EB #F4F7FB #94A3B8 #7C8EA6 #FFFFFF #8A9BB8 #FFFFFF #2563EB #38BDF8 #122340 #60A5FA #0D281D #4ADE80 #166534 #2C1B0E #FB923C #9A3412 #2E1216 #F87171 #991B1B #DC2626 #1F1738 #A78BFA #5B21B6",
  ];
  const selectors = [':root, [data-theme="light"]', '[data-theme="dark"]'];
  for (let mode = 0; mode < 2; mode++) {
    const body = css.slice(css.indexOf(selectors[mode])).split("}")[0];
    assert.equal((body.match(/--color-[\w-]+:\s*#[\da-f]+;/gi) ?? []).length, 34);
    names.forEach((name, i) => assert.ok(body.includes(`--color-${name}: ${values[mode].split(" ")[i]};`), `${mode}:${name}`));
  }
  assert.match(css, /--rail-width: 68px/);
  for (const [alias, target] of [["bg-muted", "bg-subtle"], ["status-enterprise-bg", "status-org-bg"], ["border-strong", "border-default"]]) assert.ok(css.includes(`--color-${alias}: var(--color-${target})`));
  assert.doesNotMatch(css.slice(css.indexOf("/* ===== Desktop Shell")), /#[\da-f]{3,8}\b/gi);
});

test("CSS 通用 textarea 基线不使用高权重元素选择器覆盖沉淀指引提示词高度，且不给 tabindex=-1 弹窗画外焦点框", async () => {
  const css = await readFile(new URL("../src/styles.css", import.meta.url), "utf8");
  assert.doesNotMatch(css, /^textarea\.form-input\b/m);
  assert.match(css, /:where\(textarea\)\.form-input\s*\{[^}]*min-height:\s*84px;/s);
  const captureRule = css.match(/\.capture-prompt\s*\{([^}]+)\}/);
  assert.ok(captureRule, "missing .capture-prompt rule");
  const minHeight = Number(captureRule[1].match(/min-height:\s*(\d+)px/)?.[1] ?? 0);
  assert.ok(minHeight >= 400, `expected .capture-prompt min-height >= 400px, got ${minHeight}`);
  assert.match(css, /\[tabindex\]:not\(\[tabindex="-1"\]\):focus-visible/);
});
