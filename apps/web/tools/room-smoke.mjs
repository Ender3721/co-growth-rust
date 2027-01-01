// A private local desktop, two independent callers and a real canvas editor.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {createHash,randomBytes,randomUUID} from "node:crypto";
import {mkdir, mkdtemp, readFile, writeFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";

const repo=fileURLToPath(new URL("../../../",import.meta.url));
const evidence=join(repo,".tmp","room-ui");
await mkdir(evidence,{recursive:true});
const temp=await mkdtemp(join(evidence,"case-"));
const executable=process.env.CG_DESKTOP_CLIENT||join(repo,"target","debug",process.platform==="win32"?"co-growth-local.exe":"co-growth-local");
const hash=x=>createHash("sha256").update(x).digest("hex");
const key=hash(temp);
const dir=join(temp,"rooms",key);
await mkdir(dir,{recursive:true});
const launch=async dedicated=>{
  const secret=randomBytes(32).toString("hex"),binding_id=randomUUID();
  const pending=async()=>writeFile(join(dir,"request.json"),JSON.stringify({
    workspace:join(temp,"Canvas sample"),binding_id,proof:hash(secret),dedicated,expires:Date.now()+600000,
  }));
  await pending();
  const host=spawn(executable,[],{windowsHide:true,stdio:["ignore","pipe","ignore"], env:{...process.env,
    CO_GROWTH_CONFIG_HOME:temp,CO_GROWTH_DATA:dedicated?join(dir,"library"):join(temp,"user-library"),
    CO_GROWTH_ROOM:dedicated?key:"",CO_GROWTH_PORT:"0",CO_GROWTH_NO_OPEN:"1"}});
  const url=await new Promise((ok,no)=>{
    const timer=setTimeout(()=>no(Error("Desktop startup timed out")),25000);
    let partial="";
    host.once("exit",()=>{clearTimeout(timer);no(Error("Desktop exited"));});
    host.stdout.on("data",buf=>{
      partial+=buf.toString();
      const match=partial.match(/http:\/\/127\.0\.0\.1:\d+\/#unlock=[a-f0-9-]{72}/);
      if(match){clearTimeout(timer);ok(match[0]);}
    });
  });
  const origin=new URL(url).origin;
  const call=async(operation,status=200)=>{
    const res=await fetch(origin+"/room",{method:"POST",headers:{"content-type":"application/json",authorization:"Room "+secret},
      body:JSON.stringify({binding_id,operation})});
    assert.equal(res.status,status,operation.action);
    return res.json();
  };
  const send=(event_id,sender,text,reply_to,to)=>call({action:"post",message:{event_id,sender,text,kind:reply_to?"answer":"question",reply_to,to}});
  return {host,url,call,send,binding_id,origin};
};
const browser=await chromium.launch({headless:true,...(process.env.CHROMIUM_BIN?{executablePath:process.env.CHROMIUM_BIN}:process.platform==="win32"?{channel:"msedge"}:{})});
const errors=[];
const start=async(app)=>{
  const page=await browser.newPage({viewport:{width:1440,height:900},locale:"zh-CN"});
  page.setDefaultTimeout(12000);
  page.on("pageerror",error=>errors.push(error.message.slice(0,100)));
  page.on("request",r=>{
    if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==app.origin)errors.push("nonlocal request");
  });
  await page.goto(app.url);
  return page;
};
const button=(p,name)=>p.getByRole("button",{name,exact:true}).first();
const capture=async(p,name)=>p.screenshot({path:join(evidence,name+".png"),animations:"disabled"});
const layout=async(page)=>{
  const [panel,dock,tools,guide]=await Promise.all(["#lc-talk",".canvas-left-dock",".canvas-view-tools",".guide-open"]
    .map(s=>page.locator(s).boundingBox()));
  assert(guide.y>=tools.y+tools.height,"task guide clears font and view controls");
  return {left:dock.x+dock.width,right:panel.x};
};
const legible=async(page,id)=>{
  const {left,right}=await layout(page);
  const card=page.locator('.react-flow__node[data-id="'+id+'"]');
  const bounds=await card.boundingBox();
  assert(bounds&&bounds.x>=left-1&&bounds.x+bounds.width<=right+1,"card fits beside the feed");
  assert(bounds.width>=320,"follow keeps readable card size");
  const metrics=await card.locator(".node-main-content .node-content").first().evaluate(el=>
    ({scroll:el.scrollHeight,visible:el.clientHeight}));
  assert(metrics.scroll<=metrics.visible+2,"short text should fit without scrolling "+JSON.stringify(metrics));
};
let running,page;
try{
  running=await launch(true);
  const app=running;
  const first=await app.send("check","Codex · 集成","本地画布可以同时接收多个会话的消息。你能看清问题和回复吗？请检查窄窗口和普通窗口，并把检查结果留在这张图上。",null,"客户端");
  page=await start(app);
  await page.locator(".react-flow__node").first().waitFor();
  assert.equal(await page.locator(".react-flow__node").count(),1);
  const began=performance.now();
  const second=await app.send("reply","客户端","已核对，点消息旁的定位就能找到原卡。输入时焦点保持在编辑器里。",first.node,"集成");
  await page.locator(".react-flow__node").nth(1).waitFor({state:"attached"});
  const latency=Math.round(performance.now()-began);
  await page.locator("#lc-talk article").nth(1).waitFor();
  await page.waitForTimeout(500);
  await legible(page,first.node);
  await legible(page,second.node);
  const follow=page.getByRole("checkbox",{name:"跟随新消息"});
  assert(await follow.isChecked());
  await capture(page,"connected");
  // A real room card and its feed entry must use the same sender mark.
  for(const [index,item] of [first,second].entries()){
    const color=await page.locator("#lc-talk article").nth(index).evaluate(el=>el.style.getPropertyValue("--speaker-color"));
    assert.match(color,/^#[a-f0-9]{6}$/);
    const card=page.locator('.react-flow__node[data-id="'+item.node+'"] .speaker-card').first();
    assert.equal(await card.evaluate(el=>el.style.getPropertyValue("--speaker-color")),color);
  }
  await page.locator("#lc-talk article").last().getByRole("button",{name:"回复"}).click();
  const composer=page.getByRole("textbox",{name:"在画布上留言"});
  await composer.fill("我想在一张图里看到这几条记录。");
  await app.send("during","Codex · 集成","我会把这条问题和验收结果保留在一起。",second.node,"客户端");
  await page.locator("#lc-talk article").nth(2).waitFor();
  assert.equal(await composer.inputValue(),"我想在一张图里看到这几条记录。");
  assert(await composer.evaluate(el=>el===document.activeElement));
  await composer.press("Control+Enter");
  await page.locator("#lc-talk article").nth(3).waitFor();
  const feed=await app.call({action:"messages",after:0,limit:10});
  assert.equal(feed.messages[3].reply_to,second.node);
  assert.equal(feed.messages[3].sender,"我");
  assert.equal((await app.call({action:"canvas"})).edges.length,3);
  await page.setViewportSize({width:850,height:620});
  await page.waitForTimeout(540);
  await legible(page,feed.messages[3].node);
  assert(await page.locator(".lc-talk-messages").evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop<3),
    "resizing a pinned feed keeps the latest reply visible");
  await capture(page,"compact");
  await page.locator("#lc-talk article").first().getByRole("button",{name:"定位"}).click();
  assert(!await page.locator("#lc-talk").isVisible());
  assert(!await page.locator("#lc-talk input").isChecked());
  await page.setViewportSize({width:1440,height:900});
  const beforeFilter=await app.call({action:"canvas"});
  await page.locator(".speaker-open").click();
  await page.getByRole("button",{name:"客户端 发出 1",exact:true}).click();
  assert.equal(await page.locator(".speaker-match").count(),1);
  await button(page,"下一张匹配卡片").click();
  await page.locator('.react-flow__node.selected[data-id="'+second.node+'"]').waitFor();
  await page.locator(".speaker-guide").getByRole("button",{name:"查看上文"}).click();
  await page.locator('.react-flow__node.selected[data-id="'+first.node+'"]').waitFor();
  await page.locator(".speaker-guide").getByRole("button",{name:"取消强调"}).click();
  assert.equal((await app.call({action:"canvas"})).version,beforeFilter.version);
  await page.waitForTimeout(400);
  await button(page,"新建卡片").click();
  const writing=page.locator('.react-flow__node [contenteditable="true"]:visible,.react-flow__node textarea:visible').last();
  await writing.fill("输入期间保留我的编辑");
  await app.send("editing","DeepSeek Harness","并发检查完成。",first.node,"集成");
  await page.locator(".react-flow__node").nth(5).waitFor({state:"attached"});
  await page.locator(".react-flow__pane").first().click({position:{x:250,y:350}});
  await page.keyboard.press("Control+s");
  await page.waitForTimeout(1300);
  const board=await app.call({action:"canvas"});
  assert(board.nodes.some(n=>n.content.includes("输入期间保留我的编辑")));
  assert(board.nodes.some(n=>n.content.includes("并发检查完成")));
  assert.equal(board.nodes.length,6);
  await capture(page,"edited");
  await button(page,"会话协作").click();
  await follow.check();
  for(let i=0;i<31;i++)await app.send("branch-"+i,"集成","这是一张比较早的问题卡的第 "+(i+1)+" 条独立回复。",first.node,"客户端");
  const latest=await app.send("far","集成","这里回复一张相距很远的原卡。可以直接读到新的消息，还能从侧栏回到上文。",first.node,"客户端");
  await page.locator("#lc-talk article").last().filter({hasText:"相距很远"}).waitFor();
  await page.waitForTimeout(600);
  await legible(page,latest.node);
  await capture(page,"history");
  await button(page,"较早消息").click();
  await page.locator("#lc-talk article").first().filter({hasText:"多个会话"}).waitFor();
  assert(!await follow.isChecked());
  await app.send("next","客户端","查看历史时收到的新消息。",null,"集成");
  await page.waitForTimeout(400);
  assert.equal(await page.locator("#lc-talk article").filter({hasText:"查看历史时收到"}).count(),0);
  await button(page,"回到最新").click();
  await page.locator("#lc-talk article").last().filter({hasText:"查看历史时收到"}).waitFor();
  await page.locator(".lc-talk-messages").evaluate(el=>{el.scrollTop=100;});
  await button(page,"回到最新").waitFor();
  await app.send("while-scrolling","集成","正在浏览旧消息时，不能把用户拉回到最新消息。");
  await page.locator("#lc-talk article").last().filter({hasText:"正在浏览旧消息"}).waitFor();
  assert(await page.locator(".lc-talk-messages").evaluate(el=>el.scrollTop<200));
  await button(page,"回到最新").click();
  await page.locator(".lc-talk-messages").evaluate(el=>{
    if(el.scrollHeight-el.clientHeight-el.scrollTop>3)throw Error("did not return to latest");
  });
  await button(page,"断开").click();
  await page.locator("#lc-talk blockquote").waitFor();
  await app.call({action:"status"},403);
  await page.close();running.host.kill();
  running=await launch(false);
  page=await start(running);
  await button(page,"暂不登录，直接使用").click();
  await page.getByRole("button",{name:/最近编辑的画布|Recently edited canvases/i}).click();
  const recent=page.locator(".dashboard-recent-list .canvas-project-open");
  await recent.waitFor({state:"visible"});
  assert.equal(await recent.count(),1,"the isolated workspace has a single recent canvas");
  await recent.click();
  await button(page,"会话协作").click();
  await button(page,"只读").waitFor();
  await page.setViewportSize({width:1150,height:800});
  await page.waitForTimeout(300);
  await layout(page);
  await capture(page,"permission");
  await button(page,"只读").click();
  await button(page,"断开").waitFor();
  assert(!await page.getByRole("checkbox",{name:"跟随新消息"}).isChecked());
  assert.equal(await page.locator("#lc-talk article").count(),0);
  assert.equal((await running.call({action:"status"})).write,false);
  await running.call({action:"post",message:{event_id:"denied",sender:"sample",kind:"done",text:"denied"}},403);
  await button(page,"断开").click();
  await page.locator("#lc-talk blockquote").waitFor();
  await running.call({action:"canvas"},403);
  assert.deepEqual(errors,[]);
  console.log("PASS desktop live room, notification to card (ms)",latency,"reply links, human input, concurrent edit, read-only, access removal, no external requests");
}catch(error){
  if(page&&!page.isClosed())await capture(page,"failure");
  console.error("Page problems",errors);
  throw error;
}finally{
  await browser.close();
  running?.host.kill();
}
