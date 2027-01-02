import {randomUUID} from "node:crypto";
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
    await page.getByText("本地空间",{exact:true}).first().waitFor();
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
    // Simulate an older recent-file entry with geometry but no saved titles.
    let legacy;
    const path="**/api/cgraph/recent";
    if(!signedIn)await page.route(path,async route=>{
      const response=await route.fetch();
      const rows=await response.json();
      legacy=rows[0];
      await route.fulfill({response,json:rows.map(({previewTitles,...row})=>row)});
    });
    await click("关闭图文档");
    if(await page.getByRole("dialog",{name:"保存对文件的修改？"}).isVisible())await click("放弃修改");
    await workspace.waitFor();
    assert.equal(await workspace.inputValue(),"local-files");
    await page.getByRole("button",{name:"打开 "+name}).waitFor();
    if(!signedIn){
      await page.unroute(path);
      const refresh=page.getByRole("button",{name:"补齐缩略图"});
      await refresh.waitFor();
      const [updated]=await Promise.all([
        page.waitForResponse(r=>r.url().includes("/cgraph/workspace/")&&r.request().postDataJSON()?.refresh===legacy.id),
        refresh.click()
      ]);
      const current=await updated.json();
      assert.equal(current.opened,legacy.opened,"refresh preserves the recent-file ordering");
      assert.deepEqual(current.previewTitles,legacy.previewTitles);
      assert.deepEqual(await readFile(file),Buffer.from(graph),"refresh never changes the file");
      await refresh.waitFor({state:"detached"});
    }
    const thumbnail=page.locator(".cg-reopen .cg-structure");
    await page.locator(".cg-reopen").getByRole("img",{name:"本地画布图结构缩略图"}).waitFor();
    const checkStructure=async(first="起点")=>{
      await thumbnail.scrollIntoViewIfNeeded();
      await thumbnail.locator(".canvas-preview-title-face").first().waitFor();
      assert.equal(await thumbnail.locator(".canvas-preview-title-face").count(),2);
      assert.deepEqual(await thumbnail.locator(".canvas-overview-title span").allTextContents(),[first,"终点"]);
      assert.equal((await thumbnail.locator(".canvas-preview-count").innerText()).trim(),"2 个节点");
      assert.equal(await thumbnail.locator("line").count(),1);
      assert(!/本地内容|丢弃/.test(await thumbnail.innerHTML()));
    };
    await checkStructure();
    const titleInList=page.locator(".cg-reopen .canvas-project-copy");
    assert.equal(await titleInList.locator("h3").innerText(),"本地画布");
    assert((await titleInList.innerText()).includes(name));
    assert.match(await titleInList.locator("p").innerText(),/^2 个节点/);
    await page.getByRole("button",{name:"新建 .cgraph",exact:true}).waitFor();
    // Inspect what would be offered to the native Save As dialog, then cancel.
    let blank;
    await page.route("**/api/session/cgraph/files/copy",async route=>{
      blank=route.request().postDataBuffer();
      await route.fulfill({contentType:"application/json",body:"null"});
    });
    await Promise.all([page.waitForResponse(r=>r.url().endsWith("/cgraph/files/copy")),click("新建 .cgraph")]);
    assert.match(Buffer.from(unzipSync(blank)["graph.txt"]).toString("utf8"),/Co-Growth CGraph\/5-draft\.1/);
    await Promise.all([page.waitForResponse(r=>r.url().endsWith("/cgraph/files/copy")),click("新建 .cgraphx")]);
    assert.match(Buffer.from(unzipSync(blank)["graph.txt"]).toString("utf8"),/Co-Growth CGraphX\/1-draft\.1/);
    await page.unroute("**/api/session/cgraph/files/copy");
    assert.equal(await workspace.inputValue(),"local-files");
    assert.deepEqual(await readFile(file),Buffer.from(graph));
    assert.equal(await page.getByRole("button",{name:"登录并同步"}).count(),0);
    if(signedIn)await page.locator(".topbar",{hasText:"测试用户"}).waitFor();
    await shot(signedIn?"signed":"guest");
    await page.setViewportSize({width:390,height:800});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    await shot("compact-list");
    if(!signedIn){
      const heading=page.locator("#local-space-title");
      const dialog=page.locator("dialog.cg-languages");
      const changeLanguage=async(name,language)=>{
        await click(name);
        await dialog.locator("select").first().selectOption(language);
        await dialog.locator("footer button").last().click();
        await dialog.waitFor({state:"detached"});
      };
      const checkHeader=async width=>{
        await page.setViewportSize({width,height:800});
        const sidebar=page.locator("#app-sidebar");
        const trigger=page.locator(".lc-desktop .menu-button");
        // The closing drawer delays visibility:hidden until its slide completes.
        await sidebar.waitFor({state:width>800?"visible":"hidden"});
        await trigger.waitFor({state:width<=800?"visible":"hidden"});
        const layout=await heading.evaluate(async title=>{
          await document.fonts.ready;
          const head=title.closest(".canvas-library-head"),controls=head.querySelector(".library-header-controls");
          const rect=el=>el.getBoundingClientRect();
          const range=document.createRange();range.selectNodeContents(title);
          const boxes=Array.from(controls.querySelectorAll("button,select"),rect).filter(b=>b.width);
          return {
            lines:range.getClientRects().length,
            space:rect(controls).top-rect(head.querySelector("p")).bottom,
            visible:boxes.length,
            clipped:boxes.some(b=>b.left< -1||b.right>innerWidth+1),
            overlap:boxes.some((b,i)=>boxes.slice(i+1).some(a=>
              Math.min(a.right,b.right)>Math.max(a.left,b.left)+1&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top)+1))
          };
        });
        assert(layout.visible>=5&&layout.lines===1&&layout.space<28&&!layout.clipped&&!layout.overlap,
          width+"px local file actions: "+JSON.stringify(layout));
      };
      await checkHeader(852);
      await changeLanguage("语言设置","en");
      await page.locator("#local-space-title",{hasText:"Local files"}).waitFor();
      for(const width of [390,720,800,801,852,1000,1001,1280])await checkHeader(width);
      await changeLanguage("Language settings","auto");
      await page.locator("#local-space-title",{hasText:"本地空间"}).waitFor();
      console.log("PASS local file heading, category and file actions fit Chinese and English split views");
    }
    await page.setViewportSize({width:1440,height:900});
    const syncFilter=page.getByLabel("文件同步状态");
    const listedFile=page.getByRole("button",{name:"打开 "+name,exact:true});
    await syncFilter.selectOption("linked");
    await listedFile.waitFor({state:"detached"});
    await syncFilter.selectOption("offline");
    await listedFile.waitFor();
    await page.getByLabel("搜索本地空间").fill("没有结果");
    await page.getByText("没有匹配的本地文件").waitFor();
    await page.getByLabel("搜索本地空间").fill("终点");
    await thumbnail.waitFor();
    await click("打开 "+name);
    await page.locator('.react-flow__node.selected[data-id="b"]').waitFor();
    await click("关闭图文档");await workspace.waitFor();
    await page.getByLabel("搜索本地空间").clear();
    await click("复制或同步 "+name);
    await page.getByRole("dialog",{name:"复制或同步",exact:true}).waitFor();
    await click("复制到空间");await status("已复制到");
    await click("设置同步");await status("已开始同步");await shot("sync");
    await page.getByRole("dialog").getByRole("button",{name:"关闭"}).last().click();
    await title.fill("同步后的内容");
    await Promise.all([page.waitForResponse(r=>r.url().includes("/cgraph/workspace/")&&r.request().postDataJSON()?.action==="push"&&r.ok()),page.keyboard.press("Control+s")]);
    await page.locator(".cg-file-name",{hasText:"已同步"}).waitFor();
    const linkedBytes=await readFile(file);
    const [verified]=await Promise.all([page.waitForResponse(r=>r.request().method()==="HEAD"&&r.url().includes("/cgraph/files/")),
      page.keyboard.press("Control+s")]);
    assert(verified.ok());
    assert.deepEqual(await readFile(file),linkedBytes);
    await page.locator(".cg-file-name",{hasText:"已同步"}).waitFor();
    await click("关闭图文档");await syncFilter.waitFor();
    await syncFilter.selectOption("linked");
    await page.getByLabel("搜索本地空间").fill("试验");
    await listedFile.waitFor();
    const linkButton=page.getByRole("button",{name:"复制或同步 "+name,exact:true});
    await linkButton.getByText(/同步到 .*本地画布/).waitFor();
    await syncFilter.selectOption("offline");
    await listedFile.waitFor({state:"detached"});
    await syncFilter.selectOption("all");
    await listedFile.waitFor();
    await page.getByLabel("搜索本地空间").clear();
    console.log("PASS local-only and linked filters, search and target title");
    await workspace.selectOption("personal");
    const cards=page.locator(".lc-projects[data-kind=canvas] .canvas-project-card",{hasText:"本地画布"});
    await cards.first().waitFor();assert.equal(await cards.count(),2);
    await cards.filter({hasText:"同步后的内容"}).first().waitFor();
    assert.equal(await cards.filter({hasText:"同步后的内容"}).count(),1);
    if(!signedIn){
      const api=async(path,body)=>{
        const token=await page.evaluate(()=>sessionStorage.getItem("cg.session"));
        const response=await fetch(new URL(target).origin+"/api"+path,{
          method:body?"POST":"GET",headers:{authorization:"Bearer "+token,"content-type":"application/json"},
          body:body?JSON.stringify(body):undefined});
        assert(response.ok,path+" "+response.status);return response.json();
      };
      const readPreview=box=>box.locator(".canvas-project-preview").evaluate(el=>({
        size:[el.clientWidth,el.clientHeight],
        titles:[...el.querySelectorAll(".canvas-preview-title-face")].map(n=>[n.title,n.style.cssText]).sort(),
        lines:[...el.querySelectorAll(".cg-structure-links line")].map(n=>
          ["x1","x2","y1","y2"].map(attr=>n.getAttribute(attr)).concat(!!n.getAttribute("marker-end"))),
      }));
      const panel=cards.filter({hasText:"同步后的内容"});
      const preview=await readPreview(panel);
      assert.equal(preview.titles.length,2);assert.equal(preview.lines.length,1);
      await shot("preview");
      const {link}=(await api("/cgraph/recent"))[0];
      const {canvas,nodes,edges,document}=await api("/cgraph/spaces/personal/"+link.view);
      assert.equal(canvas.version,link.version);
      assert(document.parts.length>=2);
      const end=nodes.find(n=>n.title==="终点");end.content="空间更新的正文";
      await api("/spaces/personal/commands/"+randomUUID(),{action:"save",view:link.view,version:canvas.version,
        draft:{title:canvas.title,nodes,edges}});
      await workspace.selectOption("local-files");
      await thumbnail.waitFor();
      assert.deepEqual(await readPreview(page.locator(".cg-reopen")),preview);
      await click("打开 "+name);
      await click("复制或同步");
      await page.getByRole("button",{name:"从空间更新文件"}).waitFor();
      await shot("write-back");
      await click("从空间更新文件");
      await page.getByRole("dialog").waitFor({state:"detached"});
      await title.waitFor();
      assert.match(Buffer.from(unzipSync(await readFile(file))["graph.txt"]).toString("utf8"),/空间更新的正文/);
      assert.equal((await api("/cgraph/recent"))[0].link.modified,false);
    }else{
      await workspace.selectOption("local-files");await click("打开 "+name);
    }
    await click("复制或同步");await click("停止同步");await status("已停止同步");
    await page.keyboard.press("Escape");
    const windowClose=async()=>assert.equal(await page.evaluate(()=>window.__coGrowthClose?.()),"cancel");
    await title.fill("丢弃");await windowClose();await click("取消");assert.equal(await title.inputValue(),"丢弃");
    await windowClose();await click("放弃修改");await click("打开 "+name);
    assert.equal(await title.inputValue(),"同步后的内容");
    await page.keyboard.press("Control+w");await workspace.waitFor();
    await click("打开 "+name);await title.waitFor();await windowClose();await workspace.waitFor();
    assert.equal(await workspace.inputValue(),"local-files");
    await thumbnail.waitFor();await checkStructure("同步后的内容");
    if(!signedIn){
      await click("设置");
      const tab=name=>page.getByRole("tab",{name,exact:true});
      const review=page.getByRole("alertdialog",{name:"确认影响范围"});
      const settings=page.locator(".lc-settings");
      assert.equal(await settings.locator("header button[aria-label=关闭]").count(),0);
      await shot("settings-basic");
      await tab("基础设置").focus();await page.keyboard.press("End");
      await tab("平台信息").and(page.locator('[aria-selected="true"]')).waitFor();
      const version=await settings.locator(".lc-app-version").innerText();
      assert.match(version,/v\d+\.\d+\.\d+/);
      await page.route("**/api/runtime/windows-release",r=>r.fulfill({json:{version:"99.0.0"}}));
      await click("检查更新");
      await settings.getByRole("link",{name:/下载新版/}).waitFor();
      assert((await page.getByRole("tabpanel").innerText()).includes(version.split("v").at(-1)));
      await shot("settings-platform");
      await tab("平台信息").focus();await page.keyboard.press("ArrowLeft");
      const query=page.getByRole("searchbox",{name:"搜索模块"});
      assert.equal(await query.count(),0);
      await shot("settings-advanced");
      await page.getByLabel("关系箭头由子指向父").check();
      const openBuilder=async()=>{
        await click("进入构建空间");await page.locator(".run-app").waitFor();
        await click("模块列表");await query.fill("引领模式");
      };
      await openBuilder();
      const guide=page.getByRole("switch",{name:"引领模式"});
      assert.equal(await guide.getAttribute("aria-checked"),"true");
      await guide.click();await review.getByRole("button",{name:"取消"}).click();
      assert.equal(await guide.getAttribute("aria-checked"),"true");
      await guide.click();await review.getByRole("button",{name:"确认应用"}).click();
      await guide.and(page.locator('[aria-checked="false"]')).waitFor();
      assert.equal(await query.inputValue(),"引领模式");
      await click("返回工作界面");
      await workspace.selectOption("local-files");await click("打开 "+name);await title.waitFor();
      await page.locator(".canvas-mode-switch button",{hasText:"极速"}).waitFor();
      assert.equal(await page.getByRole("button",{name:"引领",exact:true}).count(),0);
      await page.keyboard.press("Control+w");await thumbnail.waitFor();
      await click("设置");await tab("进阶设置").click();
      assert(await page.getByLabel("关系箭头由子指向父").isChecked());
      await page.getByLabel("关系箭头由子指向父").uncheck();
      await openBuilder();
      await guide.click();await review.getByRole("button",{name:"确认应用"}).click();
      await guide.and(page.locator('[aria-checked="true"]')).waitFor();
      await click("返回工作界面");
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
    await page.locator(".cg-file-name",{hasText:"本地空间"}).waitFor();
    await page.keyboard.press("Control+w");
    await thumbnail.locator(".canvas-preview-title-face").nth(3).waitFor();assert.equal(await thumbnail.locator(".canvas-preview-title-face").count(),4);
    await click("打开 "+name);await title.waitFor();
    await click("引领");
    await page.getByLabel("学习目标").fill("测试放弃");
    await page.getByLabel("学习步骤，每行一步").fill("不保留的卡片");
    await click("放入画布");
    await page.waitForFunction(()=>document.querySelectorAll(".react-flow__node").length===5);
    await page.keyboard.press("Control+w");await click("放弃修改");
    await thumbnail.locator(".canvas-preview-title-face").nth(3).waitFor();assert.equal(await thumbnail.locator(".canvas-preview-title-face").count(),4);
    page.once("dialog",d=>d.accept());await click("移除记录 "+name);await page.locator(".cg-reopen").waitFor({state:"detached"});
    assert((await readFile(file)).length>0);
    if(!signedIn){
      await click("其他功能");
      for(const label of ["文本分点","玩转聊天记录","文档解","写日记","写经验","客户端皮肤","自定义模块","打开图文档"]){
        await page.getByRole("button",{name:label,exact:true}).waitFor();
      }
      for(const label of ["文件逆 RAG","模型评价广场"])assert(await page.getByLabel(label,{exact:true}).count());
      const universe=page.getByRole("button",{name:"语义宇宙",exact:true});
      const assertUniverse=async online=>{
        await universe.getByText(online?"登录后可用":"离线",{exact:true}).waitFor();
        assert(await universe.isDisabled(),"A guest must connect an account first");
        assert.equal(await page.locator('a[href*="#information"]').count(),0);
      };
      // Exercise connection state without opening an external browser.
      const connected=await page.evaluate(()=>navigator.onLine);
      await assertUniverse(connected);
      const setNetwork=async value=>{
        await page.evaluate(on=>{
          if(on===null)delete navigator.onLine;
          else Object.defineProperty(navigator,"onLine",{value:on,configurable:true});
          window.dispatchEvent(new Event(navigator.onLine?"online":"offline"));
        },value);
        await assertUniverse(value??connected);
      };
      try{
        await setNetwork(false);await shot("tools-offline");
        await setNetwork(true);await shot("tools");
        await setNetwork(false);
      }finally{await setNetwork(null);}
      console.log("PASS native universe requires login online and distinguishes offline, initial online:",connected);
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
      await click("返回工作台");
      await page.locator("#app-sidebar").getByRole("button",{name:"其他功能",exact:true}).click();
      await click("自定义模块");
      await page.locator(".mm-tile").first().waitFor();
    }
    if(signedIn)await onlineExamples(page,shot);
    assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
    console.log("PASS",signedIn?"signed-in UI (session fixture)":"guest","startup file, close to local space, reopen, copy, sync, stop, switch, discard, keep original");
  }catch(e){console.error(errors, (await page.locator("body").innerText()).slice(0,600));await shot("failure");throw e;}
  finally{await page.close();if(proc.exitCode===null){const end=once(proc,"exit");proc.kill();await end;}}
}
// No cloud account or user database is used. Fixture requests exercise the
// same authenticated local shell and the packaged WebView assets.
async function onlineExamples(page,shot){
  const nav=name=>page.locator("#app-sidebar").getByRole("button",{name,exact:true}).click();
  const button=name=>page.getByRole("button",{name,exact:true}).first();
  const actions=[];
  let workspace=false,automatic=false;
  // Settings reads the profile as soon as the device reconnects. A real 401
  // from the isolated server would trigger a separate, unrelated session retry.
  const profile={name:"小林",email:"qa@example.invalid",gem:{ready:false},preferences:{anonymous:true},management:false,developer:false};
  await page.route("**/api/online",r=>r.request().postDataJSON().action==="profile"?r.fulfill({json:profile}):r.fallback());
  await page.route("**/api/session/online",r=>r.fulfill({json:{online:true,workspace,url:"https://example.invalid/#connect-device/test/online"}}));
  await page.route("**/api/runtime/new-file-sync",r=>{
    if(r.request().method()==="POST")automatic=r.request().postDataJSON().enabled;
    return r.fulfill({json:{enabled:automatic,account:"test"}});
  });
  await page.route("**/api/online/manage",r=>r.request().postDataJSON().action==="gems"
    ?r.fulfill({json:{ok:true,data:{gems:[]}}}):r.fallback());
  let scenario="success";
  await page.unroute("**/api/session");
  await page.route("**/api/session",r=>r.fulfill({json:{device:{id:"example-39",account:"test",
    name:"小林",personal:true,resumable:true,online:true,until:Date.now()+86400000}}}));
  await page.route("**/api/session/sync**",r=>{
    const url=new URL(r.request().url());
    if(url.pathname.endsWith("/progress"))return r.fulfill({body:"null",contentType:"application/json"});
    actions.push(url.searchParams.get("direction")||"both");
    const direction=actions.at(-1);
    const verification=direction==="both"?{cards:12,graphs:2,canvases:3,stored:0,total:17,lockedCards:2,
      matched:scenario==="drift"?16:17,favoriteDifferences:scenario==="favorite"?1:0,
      pinnedCards:scenario==="emptyPins"?0:3,pinDifferences:scenario==="pinDrift"?1:0}:null;
    const issues=scenario==="skip"?[{kind:"graph",key:"1001",direction:"download",reason:"暂时无法下载"}]:[];
    return r.fulfill({json:{online:true,uploaded:0,downloaded:0,pending:scenario==="pending"?1:0,favorites:0,
      skipped:issues.length,protectedGraphs:0,issues,verification,conflicts:[],copies:[],direction,lastSync:Date.now()}});
  });
  await page.route("**/api/runtime",async r=>{
    const data=await (await r.fetch()).json();
    data.enabled=[...new Set([...data.enabled,"device.sync","device.login","trace.square","online.gateway","knowledge.qa","friends.chat"])];
    data.network=["device.sync","trace.square","online.gateway","knowledge.qa","friends.chat"];
    await r.fulfill({json:data});
  });
  const activity=Array.from({length:29},(_,i)=>({day:new Date(Date.now()-i*11*86400000).toISOString().slice(0,10),count:i%8+1}));
  await page.route("**/api/spaces/personal/catalog",async r=>{
    const catalog=await (await r.fetch()).json();
    await r.fulfill({json:{...catalog,activity:[{day:activity[0].day,count:38}],accountActivity:activity}});
  });
  // The isolated Windows guest has no network adapter. Exercise both states
  // explicitly so the fixture does not inherit the host's connection status.
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"onLine",{value:false,configurable:true});
  });
  await page.reload();
  await nav("首页");
  const summary=page.locator(".activity-summary");
  await summary.getByText("29 个活跃日").waitFor();
  await shot("activity");
  assert.equal(await button("本机版本").count(),0);
  assert.equal(await button("个人活动").count(),0);
  await summary.getByText("29 个活跃日").waitFor();
  await nav("设置");
  const settings=page.locator(".lc-account");
  await settings.getByRole("button",{name:"重新连接",exact:true}).waitFor();
  assert.deepEqual(actions,[],"Offline startup must only read the cached catalog");
  await page.evaluate(()=>{
    Object.defineProperty(navigator,"onLine",{value:true,configurable:true});
    window.dispatchEvent(new Event("online"));
  });
  const status=settings.locator(".lc-sync-result");
  await status.filter({hasText:"同步成功"}).waitFor();
  assert.deepEqual(actions,["both"],"Reconnect must start a two-way comparison");
  const auto=settings.getByRole("checkbox",{name:"新建图文档默认同步到个人空间"});
  await auto.waitFor();
  assert(!(await auto.isChecked())&&!automatic);
  await auto.click();await auto.and(page.locator(":enabled:checked")).waitFor();
  assert(automatic);
  await auto.click();await auto.and(page.locator(":enabled:not(:checked)")).waitFor();
  assert(!automatic);
  assert.match(await status.innerText(),/17\/17 项.*上传 0.*下载 0/);
  assert.doesNotMatch(await settings.innerText(),/同步未完成|暂未同步|查看未同步原因|受保护/);
  assert.equal(await settings.locator(".lc-protected").isVisible(),false);
  // Return the cancelled transfer's 423 only after the user has already
  // requested a new connection. It must not lock the new session offline.
  const mode=settings.locator(".lc-status-choice");
  await page.route("**/api/session/network",r=>r.fulfill({json:{device:{id:"example-39",account:"test",
    name:"小林",personal:true,resumable:true,online:true,manualOffline:r.request().postDataJSON().offline,until:Date.now()+86400000}}}));
  const selectMode=async label=>{
    await mode.click();
    await page.getByRole("menuitemradio",{name:label,exact:true}).click();
  };
  await selectMode("离线");
  await status.filter({hasText:"已设为离线"}).waitFor();
  const held=Promise.withResolvers();
  const next=actions.length;
  await page.route("**/api/session/sync",r=>held.resolve(r),{times:1});
  await button("切回在线").click();
  await mode.getByText("正在连接…",{exact:true}).waitFor();
  const slow=await held.promise;
  assert.equal(slow.request().method(),"POST");
  await shot("reconnecting");
  await settings.getByRole("button",{name:"切回离线",exact:true}).click();
  await mode.locator(".lc-offline-tag").waitFor();
  await selectMode("在线");
  await mode.getByText("正在连接…",{exact:true}).waitFor();
  await slow.fulfill({status:423,json:{error:"manual_offline"}});
  await status.filter({hasText:"同步成功"}).waitFor();
  await mode.locator(".lc-online-tag").waitFor();
  assert.deepEqual(actions.slice(next),["both"]);
  console.log("PASS late manual-offline response cannot override the latest reconnect");
  const modal=page.locator("dialog.lc-transfer-confirm");
  for(const [label,direction,confirm] of [["上传到云端","upload","确认上传"],["下载到本机","download","确认下载"]]){
    const n=actions.length;
    await button(label).click();await modal.waitFor();
    assert.match(await modal.innerText(),/只影响这一次操作/);
    if(direction==="upload"){
      await shot("risk");await modal.getByText("取消",{exact:true}).click();
    }else await page.keyboard.press("Escape");
    await modal.waitFor({state:"hidden"});assert.equal(actions.length,n);
    await button(label).click();await button(confirm).click();
    await modal.waitFor({state:"hidden"});
    await page.waitForFunction(()=>!document.querySelector(".lc-sync-auto button").disabled);
    assert.deepEqual(actions.slice(n),[direction]);
    assert.doesNotMatch(await status.innerText(),/同步成功|版本一致/);
    assert.match(await status.innerText(),direction==="upload"?/已检查上传/:/已检查下载/);
  }
  for(const [state,message] of [["drift","16/17"],["favorite","收藏差异 1"],["pinDrift","置顶差异 1"],["pending","待上传 1"],["skip","暂未同步 1"]]){
    scenario=state;
    await button("立即同步").click();
    await status.filter({hasText:message}).waitFor();
    assert.equal(await status.getAttribute("data-warning"),"true");
    assert.doesNotMatch(await status.innerText(),/同步成功/);
  }
  await settings.getByText("查看未同步原因").click();
  await settings.getByText(/暂时无法下载/).waitFor();
  scenario="success";
  await button("立即同步").click();
  await status.filter({hasText:"同步成功"}).waitFor();
  assert.equal(await status.getAttribute("data-warning"),"false");
  await settings.locator(".lc-verification summary").click();
  await settings.getByText("云端已置顶 3 张知识卡片，两端置顶差异 0 项。",{exact:true}).waitFor();
  await settings.locator(".lc-protected").filter({hasText:"2 张卡片保留隐私锁"}).waitFor();
  assert.match(await settings.innerText(),/12 张卡片、2 幅联图和 3 幅画布/);
  assert.doesNotMatch(await settings.innerText(),/暂未同步|查看未同步原因/);
  assert.equal(actions.at(-1),"both");
  await shot("compare");
  scenario="emptyPins";
  await button("立即同步").click();
  await status.filter({hasText:"同步成功"}).waitFor();
  const details=settings.locator(".lc-verification");
  if(await details.getAttribute("open")===null)await details.getByText("同步详情",{exact:true}).click();
  const oldPins=details.getByText(/早期版本把置顶保存在浏览器里/);
  assert(!await oldPins.isVisible());
  await details.getByText("旧浏览器里的置顶没有同步？",{exact:true}).click();
  await oldPins.waitFor();
  scenario="success";
  const picture=await page.evaluate(()=>{
    const canvas=document.createElement("canvas");canvas.width=488;canvas.height=180;
    const ctx=canvas.getContext("2d");ctx.fillStyle="#e5f5ef";ctx.fillRect(0,0,488,180);
    ctx.strokeStyle="#158168";ctx.lineWidth=4;
    for(const [label,x,y] of [["收集",95,90],["整理",246,48],["复习",392,117]]){
      ctx.lineTo(x,y);ctx.stroke();
    }
    for(const [label,x,y] of [["收集",95,90],["整理",246,48],["复习",392,117]]){
      ctx.fillStyle="#107563";ctx.fillRect(x-49,y-23,98,46);
      ctx.fillStyle="white";ctx.font="22px sans-serif";ctx.fillText(label,x-22,y+7);
    }
    return canvas.toDataURL();
  });
  const examples=[
    ["未命名卡片","![学习路径](attachment:photo-1)",{name:"学习路径",embedded:true}],
    ["未命名卡片","from __future__ import annotations\n\ndef leaf(node):\n    return not node.children"],
    ["花园观察","## 雨后第七天\n薄荷长出了第三对叶片。把每周的观察连起来，对比光照和浇水的影响。"],
    ["通勤随记","![车窗外](https://example.invalid/external.png)\n下雨时的窗外。",{name:"车窗外",embedded:false}],
    ["复习清单","- 核对上周的笔记\n- 补一张思维导图\n- 试着复述给朋友"],
    ["未命名卡片","## 空间管理\n把不同课程的画布分开放。"]
  ].map(([title,excerpt,image],i)=>({id:"note-"+i,title,excerpt,image,version:1,updated:Date.now()-i*86400000,locations:i%3,pinned:i===0,favorite:false,view:null}));
  const locked={...examples[2],id:"locked",title:"私密笔记",privacyLocked:true,excerpt:"仅在主动打开后阅读"};
  examples.push(locked);
  await page.route("**/api/spaces/personal/projects/locked",r=>r.fulfill({json:{...locked,space:"personal",kind:"card",
    nodes:[{id:"1",title:locked.title,content:locked.excerpt}],edges:[]}}));
  await page.route("**/api/spaces/personal/projects?kind=card*",r=>{
    const params=new URL(r.request().url()).searchParams;
    if(params.has("catalog"))return r.fulfill({json:{
      space:"personal",available:true,limit:24,
      cards:examples.map(({id,title,pinned,updated,privacyLocked},i)=>({id,title,pinned,created:updated,updated,privacyLocked,
        type:privacyLocked?undefined:i<5?"learning":"experience"})),
      gem:{ready:true,appearance:{work:"cognitive",mode:"split",shape:"octagon",proportion:"broad",facets:"balanced",corners:"soft",reflection:"split"},activity:{level:1}}
    }});
    const ids=JSON.parse(params.get("ids")||"null");
    const items=examples.filter(item=>!ids||ids.includes(item.id));
    return r.fulfill({json:{items,total:items.length,space:"personal",kind:"card",offset:0,limit:24}});
  });
  await page.route("**/api/spaces/personal/projects/note-0",r=>r.fulfill({json:{...examples[0],space:"personal",kind:"card",nodes:[{id:"1",title:"图片",content:examples[0].excerpt,
    media:[{id:"photo-1",title:"学习路径",kind:"image",url:picture}]}],edges:[]}}));
  await nav("卡片");
  await page.waitForFunction(()=>document.querySelector(".lc-card-cover img")?.naturalWidth>0);
  const grid=page.locator(".lc-projects .canvas-project-grid");
  const body=await grid.innerText();
  assert.doesNotMatch(body,/未命名卡片|attachment:|!\[|example\.invalid/);
  assert.match(body,/from __future__ import annotations/);
  assert.equal(await grid.locator("pre").count(),1);
  assert.match(body,/隐私已锁/);
  assert(!body.includes(locked.excerpt));
  await shot("cards");
  await grid.getByText("打开卡片查看正文").click();
  await page.locator(".card-reader-document").getByText(locked.excerpt,{exact:true}).waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".lc-reader").waitFor({state:"hidden"});
  const cardPage=page.locator('.lc-projects[data-kind="card"]');
  await cardPage.getByRole("combobox",{name:"分类",exact:true}).selectOption("personal");
  await cardPage.getByRole("heading",{name:"5 张学习倾向卡"}).waitFor();
  await cardPage.getByText("星河紫",{exact:true}).waitFor();
  assert.equal(await cardPage.getByRole("link",{name:/语义宇宙/}).count(),0);
  assert.equal(await cardPage.getByRole("combobox",{name:"视图",exact:true}).locator("option[value=cluster]").count(),1);
  assert.equal(await cardPage.locator("article").count(),5);
  await shot("card-personal");
  console.log("PASS desktop personal types, gem and universe only in the view menu");
  const nodes=["播种","萌芽","生长","开花"].map((title,i)=>({id:"n"+i,title,x:i*315,y:i%2*180,width:240,height:106,content:"**阶段 "+(i+1)+"**"}));
  const edges=nodes.slice(1).map((n,i)=>({id:"e"+i,source:nodes[i].id,target:n.id}));
  const preview={count:4,nodes,edges};
  const posts=["植物生长的四个阶段","怎样整理笔记","我的第一座小花园"].map((title,i)=>({
    title,id:"p"+i,version:2,kind:["canvas","graph","card"][i],available:true,author:["小林","南风","七月"][i],status:"published",
    created_at:new Date(Date.now()-i*86400000).toISOString(),saved:false,save_count:i,introduction:"",
    excerpt:["画布图形\n画布图形\n画布图形\n种子从哪里开始变化？","**小结**：用关系串起卡片，找出还没想明白的地方。","![花园](attachment:photo-1)\n每天记录窗台上的植物，看看它们如何生长。"][i],
    preview:i===0?preview:i===1?{...preview,nodes:nodes.map((n,j)=>({...n,title:["阅读","摘录","整理","复述"][j],y:Math.abs(2-j)*126}))}:undefined
  }));
  const sent=[];
  const savedTraces=[];
  await page.route("**/api/session/sync/target?*",route=>{
    const url=new URL(route.request().url());
    assert.equal(url.searchParams.get("id"),"cloud-canvas");
    assert.equal(url.searchParams.get("kind"),"canvas");
    return route.fulfill({json:{target:{kind:"canvas",id:"personal-copy"}}});
  });
  const cardId="98765432-1234-4321-8abc-123456789abc";
  const friendId="00000000-1111-4000-a000-111111111111";
  const graphId="00000000-1111-4000-a000-111111111112";
  const deliveries=[],messages=[];
  let accepted=false;
  examples[2].accountCard=cardId;
  Object.assign(locked,{accountCard:graphId,viewProtected:true});
  let agreed=false;
  await page.route("**/api/online",r=>{
    const req=r.request().postDataJSON();
    if(req.action==="friends")return r.fulfill({json:{code:"AABBCCDDEEFF",user_id:"x",relations:[
      {name:"小明",id:friendId,status:"accepted",incoming:false,version:2,can_chat:true,unread:0},
      {name:"小晴",id:graphId,status:accepted?"accepted":"pending",incoming:true,version:1,can_chat:accepted,unread:0}
    ]}});
    if(req.action==="respond"){accepted=req.decision==="accept";return r.fulfill({json:{ok:true}});}
    if(req.action==="friendSources")return r.fulfill({json:{sources:[{kind:req.kind,id:req.kind==="card"?cardId:graphId,title:"合成分享"+req.kind}]}});
    if(req.action==="messages")return r.fulfill({json:{can_chat:true,more:false,messages:messages.filter(m=>!req.after||Number(m.id)>Number(req.after))}});
    if(req.action==="send"){
      deliveries.push(req);
      if(deliveries.length===1)return r.fulfill({status:409,json:{error:"conflict"}});
      const message={id:String(messages.length+1),sender_id:"x",body:req.body,created_at:new Date().toISOString(),items:req.fileCard?[{title:req.fileCard.name,kind:"card",size:Buffer.from(req.fileCard.bytes,"base64").length}]:[{title:"分享"+req.source.kind,kind:req.source.kind}]};
      messages.push(message);return r.fulfill({json:{message}});
    }
    if(req.action==="profile")return r.fulfill({json:profile});
    if(req.action==="plans")return r.fulfill({json:{plans:[]}});
    if(req.action==="platformUsage"){
      const counts={pending_requests:0,cached_input_tokens:178};
      return r.fulfill({json:{day:"2027-01-02",canvases:{used:3,limit:200},
        today:{...counts,model_requests:1,input_tokens:1234,output_tokens:6},
        total:{...counts,model_requests:2,input_tokens:1500,output_tokens:30},
        total_cache_usage:{status:"reported",hit_rate:14.25}}});
    }
    if(req.action==="questionConsent")return r.fulfill({json:{agreed}});
    if(req.action==="setQuestionConsent"){agreed=req.agreed;return r.fulfill({json:{agreed}});}
    if(req.action==="questionProviders")return r.fulfill({json:{providers:[{id:"zhihu",configured:true}]}});
    if(req.action==="questionModels")return r.fulfill({json:{default_model:"alpha",models:[{id:"alpha",label:"甲模型"},{id:"beta",label:"乙模型"}]}});
    if(req.action==="questionCatalog")return r.fulfill({json:{items:req.background?[]:[{id:cardId,kind:"card",title:"合成学习资料"}],more:false}});
    if(req.action==="history")return r.fulfill({json:{items:[],next_cursor:null}});
    if(req.action==="ask"){
      sent.push(req);
      return r.fulfill({json:{question:req.question,answer:"这是演示回答。",materials_used:req.materials?.card_ids?.includes(cardId)?["合成学习资料"]:undefined}});
    }
    if(req.action==="saveTrace"){
      savedTraces.push(req);
      return r.fulfill({json:{id:"cloud-canvas",kind:"canvas",already_created:false}});
    }
    if(req.action==="studyIndex")return r.fulfill({json:{items:[]}});
    assert(["traces","trace"].includes(req.action),req.action);
    return r.fulfill({json:req.action==="traces"?{posts,next:null}:{...posts[0],snapshot:{kind:"canvas",nodes,edges}}});
  });
  await nav("痕迹广场");
  await page.locator(".lc-trace-open").first().waitFor();
  const feed=page.locator(".lc-trace-list");
  const square=page.locator(".lc-online");
  assert.equal(await square.getByRole("button",{name:/构建空间|收藏/}).count(),0);
  assert.equal(await feed.getByRole("button",{name:"保存到个人空间",exact:true}).count(),3);
  assert.doesNotMatch(await feed.innerText(),/画布图形|attachment:|!\[/);
  await feed.locator(".canvas-preview-links line").nth(5).waitFor();
  assert.equal(await feed.locator(".canvas-preview-links line").count(),6);
  await shot("traces");
  await button("查看痕迹 "+posts[0].title).click();
  const traceDialog=square.getByRole("dialog",{name:posts[0].title,exact:true});
  await traceDialog.locator(".lc-trace-article .react-flow__pane").waitFor();
  await traceDialog.locator('.react-flow__node[data-id="n3"]').waitFor();
  assert.equal(await square.getByRole("button",{name:/构建空间|收藏/}).count(),0);
  await traceDialog.getByRole("button",{name:"保存到个人空间",exact:true}).click();
  await square.getByText("已保存到个人空间的画布库。已同步到本机。",{exact:true}).waitFor();
  assert.deepEqual(savedTraces,[{action:"saveTrace",id:"p0",version:2}]);
  assert.equal(actions.at(-1),"download");
  await traceDialog.getByRole("button",{name:"打开我的副本",exact:true}).waitFor();
  await shot("trace-saved");
  await page.keyboard.press("Escape");
  await traceDialog.waitFor({state:"hidden"});
  await page.setViewportSize({width:780,height:640});
  await feed.waitFor();
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await page.setViewportSize({width:1440,height:900});
  await nav("知我问答");
  const question=page.getByRole("textbox",{name:"问题",exact:true});
  const chooseModel=page.locator(".lc-qa-heading select");
  await chooseModel.selectOption("alpha");
  await question.fill("练习题");
  await button("提问").click();
  await page.locator(".qa-consent-dialog").waitFor();
  await shot("qa-consent");
  await page.locator(".qa-consent-dialog").getByRole("button",{name:"取消"}).click();
  assert.deepEqual(sent,[]);
  await question.fill("如何整理笔记？");
  await question.press("Control+Enter");
  await button("仅同意本次").click();
  await page.locator(".lc-net-answer").getByText("这是演示回答。").waitFor();
  assert.equal(sent[0].materials.library,"off");assert.equal(sent[0].model_selected,"alpha");assert.equal(sent[0].use_saved_consent,false);
  workspace=true;
  await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
  await button("允许参考个人空间卡片").waitFor({state:"hidden"});
  await question.fill("下一个问题");await chooseModel.selectOption("beta");
  await page.locator(".qa-configure").click();
  await page.getByRole("combobox",{name:"知识库材料"}).selectOption("manual");
  await page.getByRole("checkbox",{name:"合成学习资料"}).check();
  await page.getByRole("combobox",{name:"联网检索"}).selectOption("always");
  await page.getByRole("checkbox",{name:"知乎站内搜索"}).check();
  await page.locator(".qa-config-panel").getByRole("button",{name:"应用"}).click();
  await button("提问").click();
  await button("同意并记住本账号").click();
  await page.locator(".lc-net-answer").getByText(/本次参考.*合成学习资料/).waitFor();
  assert.equal(agreed,true);
  assert.equal(sent[1].model_selected,"beta");assert.deepEqual(sent[1].materials.card_ids,[cardId]);
  assert.deepEqual(sent[1].materials.web_providers,["zhihu"]);
  await question.fill("再次提问");await chooseModel.selectOption("alpha");
  await button("提问").click();
  await page.locator(".lc-net-answer h3").getByText("再次提问").waitFor();
  assert.equal(sent[2].use_saved_consent,true);
  await button("撤回账号同意").click();await button("撤回账号同意").waitFor({state:"hidden"});assert.equal(agreed,false);
  await shot("qa-advanced");
  await nav("设置");
  await page.getByText("qa@example.invalid").waitFor();
  // The existing login should support editing and reopening in this window.
  let obsoleteChecks=0,ownerName="小林";
  const tabs=page.context().pages().length;
  await page.route("**/api/online/owner",route=>{obsoleteChecks++;return route.abort();});
  await page.route("**/api/online/manage",route=>{
    const request=route.request().postDataJSON();
    if(request.action==="gems")return route.fallback();
    if(!["account","rename"].includes(request.action))return route.fulfill({status:403,json:{ok:false}});
    if(request.action==="rename")ownerName=request.body.display_name;
    return route.fulfill({json:{ok:true,data:{user:{id:"test",display_name:ownerName,email:"qa@example.invalid",email_verification_enabled:true}}}});
  });
  await button("账号信息").click();
  const manage=page.locator("dialog.mg-dialog");
  assert.equal(await manage.locator("input[type=password]").count(),0);
  await manage.getByLabel("昵称",{exact:true}).fill("桌面验证");
  await manage.getByRole("button",{name:"保存昵称"}).click();
  await manage.getByText("昵称已保存",{exact:true}).waitFor();
  assert.equal(ownerName,"桌面验证");
  assert.equal(await manage.locator("a").count(),0);assert.equal(page.context().pages().length,tabs);
  await shot("account-native");
  await manage.getByRole("button",{name:"关闭",exact:true}).click();
  await manage.waitFor({state:"hidden"});
  await button("账号信息").click();
  await manage.getByLabel("昵称",{exact:true}).waitFor();
  assert.equal(await manage.getByLabel("昵称",{exact:true}).inputValue(),"桌面验证");
  assert.equal(obsoleteChecks,0);
  assert.equal(await manage.locator("input[type=password]").count(),0);
  await manage.getByRole("button",{name:"关闭",exact:true}).click();
  console.log("PASS desktop login persists while reopening settings without a password or a new tab");
  await page.getByRole("tab",{name:"平台信息"}).click();
  await page.getByText("14.3%",{exact:true}).waitFor();
  assert.equal(await page.getByText(/开发者选项|管理者选项/).count(),0);
  await shot("usage");
  await nav("卡片");
  await cardPage.getByRole("combobox",{name:"分类",exact:true}).selectOption("all");
  await cardPage.getByRole("button",{name:"打开卡片 私密笔记"}).click();
  const shortcut=page.locator(".lc-project-share");
  const reader=page.locator('dialog.mg-dialog[data-page="read"]');
  await reader.getByRole("heading",{name:"查看强锁卡片"}).waitFor();
  assert.equal(await reader.locator("a").count(),0);
  assert.equal(await shortcut.count(),0);
  await reader.getByRole("button",{name:"关闭",exact:true}).click();
  await cardPage.getByRole("button",{name:"分享 花园观察"}).click();
  await shortcut.getByRole("combobox").selectOption(friendId);
  await shortcut.getByRole("button",{name:"发送卡片"}).click();
  await shortcut.getByRole("button",{name:"重试"}).click();
  await shortcut.getByText("已发送给 小明").waitFor();
  assert.equal(deliveries.length,2);
  assert.deepEqual(deliveries[0],deliveries[1]);assert.equal(deliveries[1].source.id,cardId);
  await shortcut.getByRole("button",{name:"关闭"}).click();
  await nav("好友");
  const searchFriends=page.getByRole("searchbox",{name:"搜索好友"});
  assert((await searchFriends.boundingBox()).width>160);
  await searchFriends.fill("不存在");
  assert.equal(await page.locator(".lc-contact-list button").count(),0);
  await searchFriends.clear();
  await page.getByRole("button",{name:"好友申请 (1)"}).click();
  await button("接受").click();
  await page.locator(".lc-contact-list").getByText("小晴").waitFor();
  await button("查看 小明 的宝石").click();
  await page.getByRole("dialog",{name:"查看 小明 的宝石"}).getByRole("button",{name:"打开聊天"}).click();
  assert.equal(await button("与 小明 聊天").getAttribute("aria-pressed"),"true");
  const composer=page.locator(".lc-net-compose");
  await composer.getByRole("button",{name:"联图",exact:true}).click();
  assert((await composer.getByRole("searchbox").boundingBox()).width>150);
  await composer.getByText("合成分享graph").click();
  await composer.getByRole("button",{name:"发送",exact:true}).click();
  await page.getByRole("log").getByText("分享graph").waitFor();
  assert.deepEqual(deliveries[2].source,{kind:"graph",id:graphId});
  messages.push({id:"3",sender_id:"other",body:"来自另一端的消息",created_at:new Date().toISOString()});
  await page.getByRole("log").getByText("来自另一端的消息").waitFor();
  assert.equal(await page.getByRole("log").getByText("分享graph").count(),1);
  await page.evaluate(()=>window.scrollTo(0,0));
  await shot("friends");
  await composer.getByRole("button",{name:"画布",exact:true}).click();
  await composer.getByText("合成分享canvas").click();
  await composer.getByRole("button",{name:"移除分享内容"}).click();
  const chatFile=composer.locator('input[type=file]');
  await chatFile.setInputFiles({name:"原件.txt",mimeType:"text/plain",buffer:Buffer.from("文件内容")});
  await composer.getByText(/发送时会转为一张可下载的文件卡片/).waitFor();
  assert.equal(deliveries.length,3);
  await composer.getByRole("button",{name:"发送",exact:true}).click();
  await page.getByRole("log").getByText("原件.txt").waitFor();
  assert.deepEqual(deliveries.at(-1).fileCard,{name:"原件.txt",bytes:Buffer.from("文件内容").toString("base64")});
  console.log("PASS in-app protected card reader, personal quick send with identical retry, accept friend, share graph and refresh");

  console.log("PASS account opt-in, foreground grant refresh, account consent and revocation, one-off references and scoped usage");
  console.log("PASS dated activity, verified sync, manual warnings, locked previews, traces and per-request model consent (fixtures)");
}
try{await check(false);await check(true);}finally{model.close();await browser.close();}

// Exercise the same executable in both interface languages and file syntaxes.
if(process.env.CG_DESKTOP_CLIENT){
  process.env.CG_PORTABLE_LANGUAGE="1";
  try{await import("./cgraph-language-smoke.mjs");}finally{delete process.env.CG_PORTABLE_LANGUAGE;}
  await import("./cgraphx-smoke.mjs");
}
