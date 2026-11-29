import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { chmod, mkdtemp, mkdir, readFile, realpath, readdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
const { CodexReviewRunner } = createRequire(import.meta.url)("../build/evolution-reviewer.cjs");
const report = { summary: "审阅完成", ready: true, issues: [], risks: ["CI 待维护者确认"], coverage: ["rules", "skills", "indexes", "docs", "rules"].map((area) => ({ area, paths: ["README.md"], reason: "范围说明" })) };
async function fixture(mode) {
 const root=await realpath(await mkdtemp(path.join(os.tmpdir(),"zhishu-review-runner-"))), workspace=path.join(root,"workspace"), bin=path.join(root,"codex-fixture.cjs");await mkdir(workspace);
 const code=`#!/usr/bin/env node
const fs=require('node:fs'),{spawn}=require('node:child_process');
const a=process.argv.slice(2);
if(a.includes('--help')){console.log('--ignore-user-config --output-schema --ephemeral --sandbox');process.exit(0);}
if(!a.includes('--ignore-user-config')||!a.includes('--ephemeral')||!a.includes('--sandbox')||process.env.GH_TOKEN)process.exit(3);
process.stdin.resume();process.stdin.on('end',()=>{
 const cwd=a[a.indexOf('-C')+1];
 if(${JSON.stringify(mode)}==='hang'){
  const script='const fs=require("node:fs");setInterval(()=>fs.writeFileSync('+JSON.stringify(cwd+'/heartbeat')+',String(Date.now())),20);';
  const c=spawn(process.execPath,['-e',script],{detached:true,stdio:'ignore'});fs.writeFileSync(cwd+'/child.pid',String(c.pid));setInterval(()=>{},1000);return;
 }
 const out=a[a.indexOf('--output-last-message')+1];
 fs.writeFileSync(out,JSON.stringify(${mode==="invalid"?JSON.stringify({...report,ready:"yes"}):JSON.stringify(report)}));
});
`;
 await writeFile(bin,code);await chmod(bin,0o755);
 return {root,workspace,bin,item:{id:'imp-'+'a'.repeat(24),title:'测试',problem:'规则一致性',evidence:[],changes:[],workspace,baseCommit:'b'.repeat(40)}};
}
test("审核执行器使用新会话、隔离参数与结构化输出，兼容同分类多条覆盖", {skip:process.platform==='win32'&&'Unix executable fixture'}, async()=>{
 const f=await fixture('valid');try{const runner=new CodexReviewRunner(f.bin);assert.equal((await runner.inspect()).available,true);const r=await runner.run(f.item,'verify',new AbortController().signal);assert.equal(r.ready,true);assert.equal(r.coverage.length,4);assert.equal(r.coverage[0].reason,'范围说明\n范围说明');}finally{await rm(f.root,{recursive:true,force:true});}
});
test("无效审核格式明确拒绝并保留本机诊断，不把字符串当通过", {skip:process.platform==='win32'&&'Unix executable fixture'}, async()=>{
 const f=await fixture('invalid');try{await assert.rejects(new CodexReviewRunner(f.bin).run(f.item,'verify',new AbortController().signal),/ready 必须是布尔值/);assert.equal((await readdir(f.root)).filter(x=>x.startsWith('review-failure-')).length,1);}finally{await rm(f.root,{recursive:true,force:true});}
});
test("取消审核会结束另起进程组的子任务，取消后不继续写入", {skip:process.platform==='win32'&&'Unix executable fixture'}, async()=>{
 const f=await fixture('hang');let pid;try{
 const controller=new AbortController(), task=new CodexReviewRunner(f.bin).run(f.item,'synchronize',controller.signal); const rejected=assert.rejects(task,/已取消/);
 const deadline=Date.now()+5000;while(Date.now()<deadline){try{pid=Number(await readFile(path.join(f.workspace,'child.pid'),'utf8'));break;}catch{await new Promise(r=>setTimeout(r,10));}}
 assert.ok(pid);await new Promise(r=>setTimeout(r,70));controller.abort();await rejected;
 const stamp=await readFile(path.join(f.workspace,'heartbeat'),'utf8');await new Promise(r=>setTimeout(r,150));assert.equal(await readFile(path.join(f.workspace,'heartbeat'),'utf8'),stamp);
 }finally{if(pid)try{process.kill(pid,'SIGKILL');}catch{}await rm(f.root,{recursive:true,force:true});}
});
