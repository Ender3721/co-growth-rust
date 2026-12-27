import {chromium} from "playwright";
import {strToU8,zipSync,unzipSync} from "fflate";
import {spawn} from "node:child_process";
import {createServer} from "node:http";
import {once} from "node:events";
import {mkdtemp,readFile,writeFile,mkdir} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {join} from "node:path";
import assert from "node:assert/strict";

const root=fileURLToPath(new URL("../../../",import.meta.url));
const dir=join(root,".tmp","local-ui");
await mkdir(dir,{recursive:true});
const exe=process.env.CG_DESKTOP_CLIENT||join(root,"target","debug","co-growth-local.exe");
const browser=await chromium.launch({headless:true,...(process.platform==="win32"?{channel:"msedge"}:{})});
const graph=zipSync({"graph.txt":strToU8('Co-Growth CGraph/5-draft.1\n图名 = "本地画布"\n文档 = "doc"\n[关系]\n@ a\n  → 相关 r b\n[细节]\n@ a | "起点"\n  正文 = "本地内容"\n@ b | "终点"\n')});
const modelCalls=[];
const model=createServer(async(req,res)=>{
  let raw="";
  for await(const part of req)raw+=part;
  const input=JSON.parse(raw);
  modelCalls.push(input.messages[1].content);
  res.writeHead(200,{"content-type":"application/json"});
  res.end(JSON.stringify({message:{content:"蒸发、凝结、降水。"}}));
});
model.listen(0,"127.0.0.1");await once(model,"listening");
async function check(signedIn){
  const data=await mkdtemp(join(dir,"files-")),name="试验.cgraph",file=join(data,name);
  await writeFile(file,graph);
  const proc=spawn(exe,[file],{cwd:data,env:{...process.env,CO_GROWTH_PORT:"0",CO_GROWTH_NO_OPEN:"1",CO_GROWTH_DATA:data,CO_GROWTH_MODEL:"local-smoke",CO_GROWTH_MODEL_PORT:String(model.address().port)},windowsHide:true,stdio:["ignore","pipe","inherit"]});
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:"zh-CN"});
  const errors=[],external=[];let sessions=0;
  page.on("pageerror",e=>errors.push(e.message));
  page.on("request",r=>{const u=new URL(r.url());if(u.pathname==="/api/session")sessions++;if(/^https?:/.test(u.protocol)&&u.hostname!=="127.0.0.1")external.push(u.hostname);});
  page.on("response",r=>{if(r.status()>=400)console.log(r.status(),new URL(r.url()).pathname);});
  const shot=async key=>{await page.waitForTimeout(450);await page.screenshot({path:join(dir,"space-"+key+".png")});};
  const click=name=>page.getByRole("button",{name,exact:true}).first().click();
  const workspace=page.getByLabel("切换工作空间");
  const status=s=>page.locator(".cg-file-prompt [role=status]").filter({hasText:s}).waitFor();
  page.setDefaultTimeout(18000);
  try{
    let target="",s="";
    for await(const chunk of proc.stdout.iterator({destroyOnReturn:false})){
      s+=chunk;target=s.match(/http:\/\/127\.0\.0\.1:\d+\/#unlock=[0-9a-f-]{72}/)?.[0];
      if(target)break;
    }
    assert(target);
    if(signedIn){
      await page.route("**/api/session",route=>route.fulfill({json:{device:{id:"account-device",account:"test",name:"测试用户",personal:true,manualOffline:true,until:Date.now()+60000}}}));
    }
    await page.goto(target);
    const title=page.locator('[data-id="a"] input.node-title-input');
    await title.waitFor();
    await page.getByText("本地空间 · 本地",{exact:true}).first().waitFor();
    await page.locator(".canvas-mode-switch button",{hasText:"极速"}).waitFor();
    await shot("editor");
    await page.setViewportSize({width:820,height:585});await shot("narrow");
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await page.setViewportSize({width:1440,height:900});
    await click("引领");
    await page.getByLabel("学习目标").fill("怎样读一本书");
    await page.getByLabel("学习步骤，每行一步").fill("读目录\n看前言\n做笔记");
    await click("放入画布");
    await page.waitForFunction(()=>document.querySelectorAll(".react-flow__node").length===5);
    await page.keyboard.press("Control+z");
    await page.waitForFunction(()=>document.querySelectorAll(".react-flow__node").length===2);
    await click("关闭图文档");
    if(await page.getByRole("dialog",{name:"保存对文件的修改？"}).isVisible())await click("放弃修改");
    await workspace.waitFor();
    assert.equal(await workspace.inputValue(),"local-files");
    await page.getByRole("button",{name:"打开 "+name}).waitFor();
    const thumbnail=page.locator(".cg-reopen .cg-structure");
    await thumbnail.getByRole("img",{name:"本地画布图结构缩略图"}).waitFor();
    const checkStructure=async()=>{
      assert.equal(await thumbnail.locator("rect").count(),2);
      assert.equal(await thumbnail.locator("line").count(),1);
      assert(!/本地内容|起点|终点|丢弃/.test(await thumbnail.innerHTML()));
    };
    await checkStructure();
    await page.getByRole("button",{name:"新建本地图文档",exact:true}).waitFor();
    // Inspect what would be offered to the native Save As dialog, then cancel.
    let blank;
    await page.route("**/api/session/cgraph/files/copy",async route=>{
      blank=route.request().postDataBuffer();
      await route.fulfill({contentType:"application/json",body:"null"});
    });
    await Promise.all([page.waitForResponse(r=>r.url().endsWith("/cgraph/files/copy")),click("新建本地图文档")]);
    assert.match(Buffer.from(unzipSync(blank)["graph.txt"]).toString("utf8"),/Co-Growth CGraph\/5-draft\.1/);
    await page.unroute("**/api/session/cgraph/files/copy");
    assert.equal(await workspace.inputValue(),"local-files");
    assert.deepEqual(await readFile(file),Buffer.from(graph));
    assert.equal(await page.getByRole("button",{name:"登录并同步"}).count(),0);
    if(signedIn)await page.locator(".topbar",{hasText:"测试用户"}).waitFor();
    await shot(signedIn?"signed":"guest");
    await page.setViewportSize({width:390,height:800});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await shot("compact-list");
    await page.setViewportSize({width:1440,height:900});
    await page.getByLabel("搜索本地空间").fill("没有结果");
    await page.getByText("没有匹配的本地文件").waitFor();
    await page.getByLabel("搜索本地空间").clear();
    await click("打开 "+name);
    await click("复制或同步");await click("复制到空间");await status("已复制到");
    await click("设置同步");await status("已开始同步");await shot("sync");
    await page.getByRole("dialog").getByRole("button",{name:"关闭"}).last().click();
    await title.fill("同步后的内容");
    await Promise.all([page.waitForResponse(r=>r.url().includes("/cgraph/workspace/")&&r.request().postDataJSON()?.action==="push"&&r.ok()),page.keyboard.press("Control+s")]);
    await page.locator(".cg-file-name",{hasText:"已同步"}).waitFor();
    await click("关闭图文档");await workspace.selectOption("personal");
    const cards=page.locator(".canvas-project-card",{hasText:"本地画布"});
    await cards.first().waitFor();assert.equal(await cards.count(),2);
    assert.equal(await cards.filter({hasText:"同步后的内容"}).count(),1);
    await workspace.selectOption("local-files");await click("打开 "+name);
    await click("复制或同步");await click("停止同步");await status("已停止同步");
    await page.keyboard.press("Escape");
    const windowClose=async()=>assert.equal(await page.evaluate(()=>window.__coGrowthClose?.()),"cancel");
    await title.fill("丢弃");await windowClose();await click("取消");assert.equal(await title.inputValue(),"丢弃");
    await windowClose();await click("放弃修改");await click("打开 "+name);
    assert.equal(await title.inputValue(),"同步后的内容");
    await page.keyboard.press("Control+w");await workspace.waitFor();
    await click("打开 "+name);await title.waitFor();await windowClose();await workspace.waitFor();
    assert.equal(await workspace.inputValue(),"local-files");
    await thumbnail.waitFor();await checkStructure();
    if(!signedIn){
      await click("设置");
      const tab=name=>page.getByRole("tab",{name,exact:true});
      const review=page.getByRole("alertdialog",{name:"确认影响范围"});
      const settings=page.locator(".lc-settings");
      await settings.locator(".lc-app-version").waitFor();
      assert.match(await settings.locator(".lc-app-version").innerText(),/v\d+\.\d+\.\d+/);
      await shot("settings-basic");
      await tab("基础设置").focus();await page.keyboard.press("End");
      await tab("平台信息").and(page.locator('[aria-selected="true"]')).waitFor();
      const version=await settings.locator(".lc-app-version").innerText();
      assert((await page.getByRole("tabpanel").innerText()).includes(version.split("v").at(-1)));
      await shot("settings-platform");
      await page.keyboard.press("ArrowLeft");
      const query=page.getByRole("searchbox",{name:"搜索设置中的模块"});
      await query.waitFor();
      await shot("settings-advanced");
      await page.getByLabel("关系箭头由子指向父").check();
      await query.fill("引领模式");
      const guide=page.getByRole("switch",{name:"引领模式"});
      assert.equal(await guide.getAttribute("aria-checked"),"true");
      await guide.click();await review.getByRole("button",{name:"取消"}).click();
      assert.equal(await guide.getAttribute("aria-checked"),"true");
      await guide.click();await review.getByRole("button",{name:"确认应用"}).click();
      await guide.and(page.locator('[aria-checked="false"]')).waitFor();
      await tab("基础设置").click();await tab("进阶设置").click();
      assert.equal(await query.inputValue(),"引领模式");
      await workspace.selectOption("local-files");await click("打开 "+name);await title.waitFor();
      await page.locator(".canvas-mode-switch button",{hasText:"极速"}).waitFor();
      assert.equal(await page.getByRole("button",{name:"引领",exact:true}).count(),0);
      await page.keyboard.press("Control+w");await thumbnail.waitFor();
      await click("设置");await tab("进阶设置").click();
      assert(await page.getByLabel("关系箭头由子指向父").isChecked());
      await page.getByLabel("关系箭头由子指向父").uncheck();
      await guide.click();await review.getByRole("button",{name:"确认应用"}).click();
      await guide.and(page.locator('[aria-checked="true"]')).waitFor();
      await workspace.selectOption("local-files");await thumbnail.waitFor();
    }
    assert.equal(sessions,1);
    await click("打开 "+name);await title.waitFor();
    await click("引领");
    await page.getByLabel("学习目标").fill("保存结构");
    await page.getByLabel("学习步骤，每行一步").fill("第一步\n第二步");
    await click("放入画布");
    await page.waitForFunction(()=>document.querySelectorAll(".react-flow__node").length===4);
    await Promise.all([page.waitForResponse(r=>r.url().includes("/cgraph/workspace/")&&
      r.request().postDataJSON()?.action==="visit"&&r.ok()),page.keyboard.press("Control+s")]);
    await page.locator(".cg-file-name",{hasText:"本地空间 · 本地"}).waitFor();
    await page.keyboard.press("Control+w");
    await thumbnail.waitFor();assert.equal(await thumbnail.locator("rect").count(),4);
    await click("打开 "+name);await title.waitFor();
    await click("引领");
    await page.getByLabel("学习目标").fill("测试放弃");
    await page.getByLabel("学习步骤，每行一步").fill("不保留的卡片");
    await click("放入画布");
    await page.waitForFunction(()=>document.querySelectorAll(".react-flow__node").length===5);
    await page.keyboard.press("Control+w");await click("放弃修改");
    await thumbnail.waitFor();assert.equal(await thumbnail.locator("rect").count(),4);
    page.once("dialog",d=>d.accept());await click("移除记录 "+name);await page.locator(".cg-reopen").waitFor({state:"detached"});
    assert((await readFile(file)).length>0);
    if(!signedIn){
      await click("其他功能");
      for(const label of ["文本分点","玩转聊天记录","文档解","写日记","写经验","客户端皮肤","自定义模块","打开图文档"]){
        await page.getByRole("button",{name:label,exact:true}).waitFor();
      }
      for(const label of ["文件逆 RAG","模型评价广场","玩信息"])assert(await page.getByLabel(label,{exact:true}).count());
      await shot("tools");
      await click("客户端皮肤");await click("黑灰");await click("保存皮肤");
      await click("恢复默认外观");await click("保存皮肤");await click("所有功能");
      await click("玩转聊天记录");await page.getByLabel("原文",{exact:true}).fill("小明：发芽了\n小江：是的");
      await click("预览卡片");await page.getByText("共 2 张卡片").waitFor();await click("所有功能");
      await click("文档解");
      await page.getByLabel("读取本机文件").setInputFiles({name:"笔记.docx",mimeType:"application/zip",buffer:Buffer.from(zipSync({"word/document.xml":strToU8('<w:document xmlns:w="test"><w:p><w:t>第一段</w:t></w:p><w:p><w:t>第二段</w:t></w:p></w:document>')}))});
      await click("预览卡片");await page.getByText("共 2 张卡片").waitFor();await click("所有功能");
      await click("写日记");await page.getByLabel("正文",{exact:true}).fill("今天学会了记笔记");await click("保存卡片");
      await page.getByRole("dialog",{name:"全屏卡片"}).getByText("今天学会了记笔记",{exact:true}).waitFor();await click("返回卡片库");
      await click("其他功能");await click("写经验");await page.getByLabel("正文",{exact:true}).fill("一次尝试");await click("保存卡片");
      await page.getByRole("dialog",{name:"全屏卡片"}).getByText("一次尝试",{exact:true}).waitFor();await click("返回卡片库");
      await click("其他功能");await click("文本分点");await page.getByLabel("原文",{exact:true}).fill("1. 先看标题\n2. 再看正文");
      await click("预览卡片");await click("新建画布");
      await page.locator(".canvas-mode-switch").waitFor();
      await shot("modes");
      await click("极速");await page.getByLabel("问题",{exact:true}).fill("说明水循环");
      await click("快速回答");
      const answer=page.locator(".lc-assist label",{hasText:"回答"}).locator("textarea");
      await answer.waitFor();
      assert.equal(await answer.inputValue(),"蒸发、凝结、降水。");
      assert.deepEqual(modelCalls,["说明水循环"]);
      await click("放入画布");await page.waitForFunction(()=>document.querySelectorAll(".react-flow__node").length===3);
      await click("引领");await click("查看任务与进度");await click("退出引领");await click("工程");
      await shot("engineering");
      await click("返回工作台");await click("其他功能");await click("自定义模块");
      await page.locator(".mm-tile").first().waitFor();
    }
    assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
    console.log("PASS",signedIn?"signed-in UI (session fixture)":"guest","startup file, close to local space, reopen, copy, sync, stop, switch, discard, keep original");
  }catch(e){console.error(errors, (await page.locator("body").innerText()).slice(0,600));await shot("failure");throw e;}
  finally{await page.close();if(proc.exitCode===null){const end=once(proc,"exit");proc.kill();await end;}}
}
try{await check(false);await check(true);}finally{model.close();await browser.close();}

// Exercise the same executable in both interface languages and file syntaxes.
if(process.env.CG_DESKTOP_CLIENT){
  process.env.CG_PORTABLE_LANGUAGE="1";
  try{await import("./cgraph-language-smoke.mjs");}finally{delete process.env.CG_PORTABLE_LANGUAGE;}
}
