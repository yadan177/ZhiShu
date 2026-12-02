import { build } from "esbuild";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import vm from "node:vm";

// 沿用 Node 原生 runner 与已有 esbuild；不为渲染进程纯逻辑增加测试框架或生成受管资产。
export async function loadRendererModule(filename) {
  const result = await build({
    entryPoints: [fileURLToPath(new URL(`../src/${filename}`, import.meta.url))],
    bundle: true, write: false, platform: "node", format: "cjs", target: "node22",
    // Phosphor 的 CJS 入口以 .js 放在 ESM 包内；按 Vite 同样选用其 ESM 并只打入所用图标。
    external: ["react", "react-dom", "react/jsx-runtime"], mainFields: ["module", "main"], jsx: "automatic", logLevel: "silent",
  });
  const module = { exports: {} };
  vm.runInThisContext(`(function(require, module, exports) { ${result.outputFiles[0].text}\n})`, { filename })(createRequire(import.meta.url), module, module.exports);
  return module.exports;
}
