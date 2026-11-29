import { validatePlugins } from "./lib/validate-plugins.mjs";
const { totalPlugins, totalSkills, errors } = await validatePlugins(process.cwd());
if (errors.length > 0) {
  console.error("插件校验失败：");
  for (const err of errors) console.error(`- ${err}`);
  process.exit(1);
}

console.log(`插件资产校验通过：${totalPlugins} 个岗位插件，${totalSkills} 个 Skills`);
