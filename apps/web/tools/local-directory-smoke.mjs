// Run against a debug build or the exact portable executable in a fresh library.
// Exercise the native picker on an interactive host. A service-only VM can
// start with a restored fixture grant and run the remaining steps unchanged.
import assert from "node:assert/strict";
import {spawn,execFile} from "node:child_process";
import {once} from "node:events";
import {promisify} from "node:util";
import {mkdir,mkdtemp,writeFile,readFile,rename,unlink,appendFile,symlink} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {join,resolve} from "node:path";
import {tmpdir} from "node:os";
import {chromium} from "playwright";

const root=fileURLToPath(new URL("../../../",import.meta.url));
const binary=process.env.CG_DESKTOP_CLIENT||join(root,"target","debug","co-growth-local.exe");
const out=resolve(process.env.CG_DIRECTORY_EVIDENCE||join(root,".tmp","directory"));
await mkdir(out,{recursive:true});
const home=await mkdtemp(join(process.env.CG_DIRECTORY_TEMP||tmpdir(),"cg-folder-"));
const fixture=join(home,"Project Delta"),data=join(home,"app");
await mkdir(data);await mkdir(fixture);
await symlink(data,join(fixture,"private-junction"),"junction");
const sub=join(fixture,"资料");
await mkdir(sub);
await writeFile(join(fixture,"fixture.txt"),"not part of a card");
await writeFile(join(sub,"第 1 章.md"),"do not send this text to the graph");
for(const name of ["设计笔记","参考资料","2027","素材"])await mkdir(join(fixture,name));
for(const name of ["README.txt","目录.csv","索引实验.md"])await writeFile(join(fixture,name),"12345678");
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:{channel:"msedge"})});
const page=await browser.newPage({viewport:{width:1360,height:850},locale:"zh-CN"});
page.setDefaultTimeout(12000);
let server,origin,headers,url;
const issues=[],writes=[],states=[];
page.on("pageerror",e=>issues.push(e.message.slice(0,160)));
page.on("request",r=>{
  if(/^https?:/.test(r.url())&&new URL(r.url()).hostname!=="127.0.0.1")issues.push("external request");
  if(r.url().includes("/commands/")&&r.method()==="POST")writes.push(r.postData()||"");
});
page.on("response",async r=>{
  const path=new URL(r.url()).pathname;
  if(r.status()>=400)issues.push(r.status()+" "+path);
  if(path.endsWith("/directory")){
    const d=await r.json().catch(()=>null);
    if(d?.connected&&d.page){states.push(d);if(states.length>5)states.shift()}
  }
});
const start=async()=>{
  server=spawn(binary,[],{cwd:data,env:{...process.env,CO_GROWTH_DATA:data,CO_GROWTH_NO_OPEN:"1",CO_GROWTH_PORT:"0"},windowsHide:true,stdio:["ignore","pipe","inherit"]});
  let response="";
  for await(const chunk of server.stdout.iterator({destroyOnReturn:false})){
    response+=String(chunk);
    const found=response.match(/http:\/\/127\.0\.0\.1:\d+\/#unlock=[0-9a-f-]{72}/);
    if(found){
      url=new URL(found[0]);origin=url.origin;
      headers={authorization:"Bearer "+url.hash.slice(8),"content-type":"application/json"};
      return;
    }
  }
  throw Error("Local launch failed");
};
const stop=async()=>{
  if(server?.exitCode===null){const done=once(server,"exit");server.kill();await done}
};
const shot=name=>page.screenshot({path:join(out,name+".png")});
const button=name=>page.getByRole("button",{name,exact:true}).first();
const click=name=>button(name).click();
const panel=page.locator(".canvas-engineering-panel");
const choose=async(cancel=false)=>{
  const picker=promisify(execFile)("powershell.exe",["-NoProfile","-NonInteractive","-ExecutionPolicy","Bypass","-File",
    fileURLToPath(new URL("pick-directory.ps1",import.meta.url)),"-Owner",String(server.pid),"-Fixture",fixture,...(cancel?["-Cancel"]:[])],
    {windowsHide:true,timeout:28000});
  await Promise.all([picker,click("连接本机目录")]);
};
const save=async()=>{
  const btn=page.locator('[data-tour="save-canvas"]');
  if(await btn.isEnabled())await btn.click();
  await page.locator('[data-tour="save-canvas"]:disabled',{hasText:"已保存"}).waitFor();
};
const enter=async(first)=>{
  await start();
  const runtime=await (await fetch(origin+"/api/runtime",{headers})).json();
  assert.equal(runtime.localDirectories,true);
  await page.goto(url.href);
  await click("暂不登录，直接使用");
  await page.locator(".lc-desktop .stat-band").waitFor();
  if(first){
    await click("新的探索与构建");await click("随心小记");
  }else await openRecent(page);
  await page.locator(".react-flow__node").first().waitFor();
  await click("工程");
  await panel.waitFor();
};
const read=async(str)=>panel.getByText(str,{exact:true}).first().waitFor();
const waitDirectory=async()=>panel.locator(".directory-list .directory-item").first().waitFor();
const confirmNext=()=>page.once("dialog",dialog=>dialog.accept());
try{
  await enter(true);
  await save();
  await click("导入与定位");await button("导入工程文件夹").waitFor();
  await click("本机目录");await button("连接本机目录").waitFor();
  await shot("01-connect");
  if(process.env.CG_DIRECTORY_RESTORE){
    const endpoint=await page.evaluate(()=>performance.getEntriesByType("resource").map(e=>e.name).find(p=>p.endsWith("/directory")));
    const view=new URL(endpoint).pathname.split("/").slice(-2)[0];
    await promisify(execFile)(process.env.PYTHON||"python",["-X","utf8",fileURLToPath(new URL("restore-directory.py",import.meta.url)),data,fixture,view],{windowsHide:true});
    await click("导入与定位");await click("本机目录");
  }else{
    await choose(true);
    await page.waitForFunction(()=>!document.querySelector(".directory-connect")?.disabled);
    await choose();
  }
  await waitDirectory();await read("实时更新");await read("按需浏览");
  assert.equal(await page.locator(".react-flow__node").count(),1);
  assert.equal(await panel.locator(".directory-item").count(),9);
  assert.equal(states.at(-1).count,9);
  assert(!JSON.stringify(states).includes(home.split("\\").at(-1)));
  await shot("02-folders");
  console.log(process.env.CG_DIRECTORY_RESTORE?"passed restore and lazy listing":"passed native cancel, choose, lazy listing");
  const endpoint=(await page.evaluate(()=>performance.getEntriesByType("resource").map(e=>e.name).find(p=>p.endsWith("/directory"))));
  assert(endpoint&&endpoint.startsWith(origin+"/api/spaces/"));
  const command=(payload,h=headers)=>fetch(endpoint,{headers:h,method:"POST",body:JSON.stringify(payload)});
  assert.equal((await command({op:"state"},{"content-type":"application/json"})).status,403);
  assert.equal((await command({op:"state"},{...headers,origin:"https://outside.invalid"})).status,403);
  assert.equal((await command({op:"connect",path:home,english:true})).status,422);
  assert.equal((await command({op:"state",folder:".."})).status,422);
  await click("打开“资料”");await read("第 1 章.md");
  if(process.env.CG_DIRECTORY_SAMPLES){
    const n=Number(process.env.CG_DIRECTORY_SAMPLES),times=[];
    assert(Number.isInteger(n)&&n>=2&&n<=100);
    const delta=join(sub,"change.txt");
    for(let i=0;i<n;i++){
      const start=performance.now();
      if(i%2)await unlink(delta);
      else await writeFile(delta,"test");
      await page.waitForFunction(present=>{
        const rows=[...document.querySelectorAll(".directory-name bdi")];
        return rows.some(row=>row.textContent==="change.txt"&&row.getBoundingClientRect().height>0)===present;
      },i%2===0);
      await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>done())));
      times.push(+(performance.now()-start).toFixed(2));
    }
    const sorted=[...times].sort((a,b)=>a-b);
    const metrics={samples:n,p50:sorted[Math.ceil(n*.5)-1],p95:sorted[Math.ceil(n*.95)-1],max:sorted[n-1],times};
    await writeFile(join(out,"latency.json"),JSON.stringify(metrics));
    console.log("Rendered live changes",metrics.p50,metrics.p95,metrics.max,"ms");
    if(n%2)await unlink(delta);
  }
  await click("将“第 1 章.md”加入画布");
  await page.locator(".directory-badge[data-state=current]").first().waitFor();
  await save();await shot("03-link");
  assert(!writes.some(d=>d.includes("do not send this text")||d.includes(home.split("\\").at(-1))));
  const baseline=writes.length;
  const source=join(sub,"第 1 章.md");
  const began=Date.now();
  await appendFile(source,"update");
  await page.locator(".directory-badge[data-state=changed]").waitFor();
  const latency=Date.now()-began;
  await rename(source,join(sub,"第 2 章.md"));
  await read("第 2 章.md");await page.locator(".directory-badge[data-state=moved]").waitFor();
  await shot("04-move");
  assert.equal(baseline,writes.length,"live metadata must not be saved as canvas edits");
  assert.equal(await page.locator(".react-flow__node").count(),2);
  await click("上一级");await read("参考资料");
  await panel.locator(".directory-item").filter({hasText:"参考资料"}).dragTo(page.locator(".react-flow__pane"),{targetPosition:{x:360,y:360}});
  await page.locator(".directory-badge").nth(1).waitFor();
  await save();
  console.log("passed account and path guards, pin, drag, metadata change and move",latency+" ms");
  await click("目录设置");await click("开启目录索引");await read("已索引 10 项");
  await page.getByLabel("搜索本机文件名").fill("第 2 章");
  await read("第 2 章.md");
  await shot("05-search");
  await click("目录设置");await click("暂停索引");await button("继续索引").waitFor();
  await click("目录设置");await read("索引已暂停");
  await page.goto("about:blank");await stop();await enter(false);
  await page.locator(".directory-badge").nth(1).waitFor();await read("索引已暂停");
  await click("目录设置");await click("继续索引");await read("已索引 10 项");
  await unlink(join(sub,"第 2 章.md"));
  await page.locator(".directory-badge[data-state=missing]").waitFor();
  await shot("06-restart");
  const beforeRebind=writes.length;
  await page.locator(".directory-badge[data-state=missing]").click();
  await button("重新关联到“README.txt”").waitFor();
  confirmNext();
  await click("重新关联到“README.txt”");
  await page.locator('.directory-badge[data-state=current][title*="README.txt"]').waitFor();
  assert.equal(beforeRebind,writes.length);
  await click("目录设置");confirmNext();await click("清除索引");await button("开启目录索引").waitFor();
  assert.equal(await page.locator(".directory-badge").count(),2);
  confirmNext();await click("断开目录");await button("连接本机目录").waitFor();
  assert.equal(await page.locator(".directory-badge").count(),0);
  assert.equal(await page.locator(".react-flow__node").count(),3);
  assert.equal(await readFile(join(fixture,"fixture.txt"),"utf8"),"not part of a card");
  assert.deepEqual(issues,[]);
  console.log("passed index, search, pause, restart, offline link, clear and disconnect");
} catch(e){
  console.error("Recent UI and request issues",issues);
  await shot("failure").catch(()=>{});
  throw e;
} finally{
  await browser.close();
  await stop();
}

async function openRecent(page){
  const open=page.locator(".dashboard-recent-list .canvas-project-open").first();
  if(!await open.isVisible())await page.getByRole("button",{name:/最近编辑的画布|Recently edited canvases/i}).first().click();
  await open.click();
}
