// Real desktop components with isolated accounts and a local-only mock transport.
// Run with node apps/web/tools/local-study-smoke.mjs after building contracts.
import assert from "node:assert/strict";
import {mkdirSync,writeFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {dirname,isAbsolute,join} from "node:path";
import {randomUUID} from "node:crypto";
import {chromium} from "playwright";
import {createServer} from "vite";

const root=fileURLToPath(new URL("..",import.meta.url));
const output=join(root,"../../.tmp/cards-study-qa");
mkdirSync(output,{recursive:true});
const moduleId=join(root,"src/local/fixture.tsx").replaceAll("\\","/");
const app=`import {useState} from "react";
import {createRoot} from "react-dom/client";
import {Study} from "./Study";
import {KnowledgeQA} from "./online/KnowledgeQA";
import {Connection} from "./online/service";
import {Management} from "./manage/service";
import {ProjectLibrary,firstPage} from "./ProjectLibrary";
import "../styles.css";
import "../skin.css";
import "./local.css";
import "./home.css";
import "./online/online.css";
const noop=()=>{};
const repo={object:async(id)=>({id,version:1,kind:"card",content:"原卡正文 "+id}),
  document:async(id)=>({id,version:1,kind:"card",title:"河流",nodes:[{content:"学习正文"}]}),
  projects:async()=>({total:4,offset:0,limit:40,items:["河流","山谷","湖泊","森林"].map((title,i)=>({
    title,id:"tile"+i,kind:"card",version:1,updated:Date.now(),cardType:i===2?"engineering":"knowledge",
    accountCard:"card"+i,excerpt:"大地与水系相互影响。".repeat(65),keywords:["水文","地貌","地理"],
    privacyLocked:i===3,viewProtected:i===3
  }))}),
  send:async(cmd)=>{window.writes.push(cmd);}
};
window.writes=[];
function Fixture(){
 const [space,switchSpace]=useState("a"),[access,enable]=useState(false);
 const [position,move]=useState(firstPage);
 const account={device:{id:"synthetic-device"},onlineAccess:true,workspaceAccess:access,offline:false,onlineError:noop,sync:async()=>true};
 const manager={account,open:cmd=>window.writes.push(cmd),unlocked:true,revision:0};
 return <Management.Provider value={manager}><Connection.Provider value={account}>
  <nav>{["a","b","cloud","qa","cards"].map(id=><button key={id} onClick={()=>switchSpace(id)}>{id}</button>)}
    <button onClick={()=>enable(!access)}>toggle access</button></nav>
  {space==="qa"?<div className="lc-online"><KnowledgeQA/></div>:space==="cards"?
   <ProjectLibrary account={account} friends kind="card" space="personal" repo={repo} stars study cloudStudy={false} canEdit canCreate
     busy={false} revision={0} position={position} move={move} read={id=>window.writes.push({read:id})} personal syncAvailable offline={false}
     refreshing={false} createCanvas={noop} created={noop} inspect={noop} open={noop}/>:
   <section className="lc-panel lc-page lc-study"><Study space={space} repo={repo} practice={false} configure={noop} cloud={space==="cloud"}/></section>}
 </Connection.Provider></Management.Provider>;
}
createRoot(document.querySelector("main")).render(<Fixture/>);
`;
const server=await createServer({
  root,configFile:false,cacheDir:join(output,"vite"),esbuild:{jsx:"automatic"},
  server:{host:"127.0.0.1",port:0,hmr:false,strictPort:false},
  optimizeDeps:{entries:[],include:["react","react-dom/client","react/jsx-dev-runtime","lucide-react","react-markdown","remark-gfm","react-dom","zod","@xyflow/react","mdast-util-from-markdown","pdfjs-dist"],esbuildOptions:{write:false,plugins:[{name:"fixture-cache",setup(build){
    build.onEnd(result=>{for(const file of result.outputFiles??[])if(isAbsolute(file.path)){
      mkdirSync(dirname(file.path),{recursive:true});writeFileSync(file.path,file.contents);
    }});
  }}]}},
  plugins:[{name:"local-fixture",resolveId(id){if(id==="/study-fixture.tsx")return moduleId;},
    load(id){if(id===moduleId)return app;}}]
});
let browser,page;
const errors=[],unknown=[],sends=[],operations=[];
const row=(title,enabled=false)=>({id:randomUUID(),title,version:1,result:null,time:null,enabled,attempts:0,today:false,mastery:10});
const cards={a:[row("春天"),row("夏天"),row("秋天")],b:[row("北极",true)],cloud:[row("已到期"),row("未来复习")]};
cards.personal=["河流","山谷","湖泊"].map((title,i)=>({...row(title,i===1),id:"tile"+i,mastery:40+i*10}));
const history=[],customId=randomUUID(),packId=randomUUID(),lookups=[];
let packLocked=false;
const index=cards.cloud.map((item,i)=>{
  item.remote=randomUUID();
  return {id:item.remote,enabled:true,mastery:i?90:30,attempts:1,today:false,
    last:"2025-01-01T00:00:00Z",next:new Date(Date.now()+(i?1:-1)*86400000).toISOString()};
});
let agreed=false;
try{
  await server.listen();
  const origin="http://127.0.0.1:"+server.httpServer.address().port;
  browser=await chromium.launch({headless:true,...(process.platform==="win32"?{channel:"msedge"}:{})});
  page=await browser.newPage({locale:"zh-CN",viewport:{width:950,height:900},serviceWorkers:"block"});
  page.setDefaultTimeout(7000);
  page.on("pageerror",e=>errors.push(e.message));
  await page.route("**/*",async route=>{
    const req=route.request(),url=new URL(req.url()),path=url.pathname;
    if(url.origin!==origin)return route.abort();
    if(path==="/fixture")return route.fulfill({contentType:"text/html",body:'<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>body{overflow:auto!important}main{padding:18px;min-width:0}nav{display:flex;gap:8px;margin-bottom:16px}</style></head><body class="lc-desktop"><main></main><script type="module" src="/study-fixture.tsx"></script></body></html>'});
    if(!path.startsWith("/api/"))return route.continue();
    const input=req.postDataJSON()??{},json=body=>route.fulfill({json:body});
    const [,space,part]=path.match(/^\/api\/spaces\/([^/]+)\/study(.*)$/)??[];
    if(space){
      const items=cards[space];
      if(!part&&req.method()==="GET")return json({items});
      if(part.startsWith("/reviews/"))return json({reviews:history.filter(h=>h.card===part.slice(9)),next_cursor:null});
      const item=items.find(i=>i.id===input.card);
      if(!part){
        Object.assign(item,{time:Date.now(),result:input.result,attempts:item.attempts+1});
        history.push({review_id:input.key,card:item.id,user_answer:input.answer,result:input.result,studied_at:item.time});
        return json({ok:true,time:item.time});
      }
      if(input.action==="membership"){item.enabled=input.enabled;return json({card_id:item.id,study_enabled:item.enabled});}
      if(input.action==="start")return json({card_id:item.id,reading_id:randomUUID(),duration_ms:420,already_read_today:item.today});
      if(input.action==="finish"){const gained=item.today?0:5;item.mastery+=gained;item.today=true;
        return json({card_id:item.id,reading_id:input.reading,gained,knowledge_mastery:item.mastery});}
    }
    if(path==="/api/online/manage"){
      operations.push(input);
      if(input.action==="cardPacks")return json({ok:true,data:{packs:input.query?.card_type==="engineering"?[{id:"engine",name:"工程包",card_ids:[]}]:[{id:"pack",name:"山河",card_ids:[]}]}});
      if(input.action==="packCard")return json({ok:true,data:{pack_id:input.id,card_id:input.target,enabled:true}});
      if(input.action==="privacy")return json({ok:true,data:{card_id:input.id,privacy_locked:input.body.locked}});
    }
    if(path==="/api/online"){
      switch(input.action){
        case "studyIndex":return json({items:index});
        case "studyHistory":return json({reviews:[{review_id:randomUUID(),studied_at:"2025-01-01T00:00:00Z",score:79,user_answer:"账号答题记录"}],next_cursor:null});
        case "studyMembership":index.find(i=>i.id===input.card).enabled=input.enabled;return json({card_id:input.card,study_enabled:input.enabled});
        case "friends":return json({relations:[{name:"同学",id:"friend",can_chat:true}]});
        case "questionConsent":return json({agreed});
        case "setQuestionConsent":agreed=input.agreed;return json({agreed});
        case "questionModels":return json({models:[{id:"model",label:"模型一"}]});
        case "questionProviders":return json({providers:[{id:"zhihu",configured:true}],custom:[{id:customId,name:"私有搜索"}],defaults:{web:"auto",library:"auto",web_providers:["zhihu"]}});
        case "questionCatalog":{
          if(input.ids)lookups.push(input.ids);
          const pack={id:packId,kind:"pack",title:"春天资料包",count:2,unavailable:packLocked};
          return json({items:input.background?[{id:cards.a[0].id,title:"背景资料",kind:"card",background:true}]:[pack],more:false});
        }
        case "ask":sends.push(input);return json({question:input.question,answer:"提问时间可核对",history_created_at:"2026-12-06T10:00:00Z"});
        case "history":return json({items:[{id:"earlier",question_preview:"以往问题",created_at:"2026-12-05T08:00:00Z"}],next_cursor:null});
        case "answer":return json({id:"earlier",question:"以往问题",answer:"以往回答",created_at:"2026-12-05T08:00:00Z"});
      }
    }
    unknown.push([path,input.action]);return route.fulfill({status:400,json:{error:"invalid"}});
  });
  await page.goto(origin+"/fixture");
  const button=name=>page.getByRole("button",{name,exact:true});
  const click=name=>button(name).click();
  const text=value=>page.getByText(value,{exact:true});
  const selector=page.locator(".lc-reading-selector");
  const choice=async(title,checked)=>{
    if(!await selector.evaluate(el=>el.open))await selector.locator("summary").click();
    const input=selector.locator("label").filter({hasText:title}).locator("input");
    if(await input.isChecked()!==checked)await input.click();
    await page.waitForFunction(({title,checked})=>Array.from(document.querySelectorAll(".lc-reading-selector label"))
      .some(l=>l.textContent.includes(title)&&l.querySelector("input").checked===checked&&!l.querySelector("input").disabled),{title,checked});
  };
  await text("请先选择想学的卡片。").waitFor();
  assert.equal(await page.locator(".lc-reading-practice").count(),0);
  await choice("春天",true);await choice("夏天",true);
  await click("复习到期卡 · 2 张");await text("本轮剩余 2 张").waitFor();
  await choice("春天",false);await text("本轮剩余 1 张").waitFor();
  assert.equal(await page.locator(".lc-reading-practice h3").innerText(),"夏天");
  await choice("夏天",false);await text("请先选择想学的卡片。").waitFor();
  assert.equal(await page.locator(".lc-reading-practice").count(),0);
  await choice("春天",true);await click("复习到期卡 · 1 张");
  await page.getByLabel("我的回答").fill("本机回答");
  await click("查看原卡片");await click("已掌握");await click("返回学习概览");
  await button("暂无到期卡").waitFor();await click("历史练习");await text("本机回答").waitFor();await click("关闭");
  await click("b");await page.locator(".lc-study-members").getByText("北极").waitFor();
  await click("a");await button("暂无到期卡").waitFor();
  console.log("PASS selected-only review, live queue, last removal, local history, space switch");
  await click("阅读式学习");
  await page.locator(".study-reading-card .lc-net-reading").waitFor();
  await page.locator(".study-reading-card").hover();
  await page.locator('.study-reading-meter[data-phase="reading"]').waitFor();
  await page.locator(".study-reading-card small").filter({hasText:"15%"}).waitFor();
  await click("放大卡片");await click("返回学习概览");
  assert(cards.a[0].today&&cards.a[0].mastery===15);
  await click("cloud");await button("复习到期卡 · 1 张").waitFor();
  assert.deepEqual(await page.locator(".lc-study-stats b").allTextContents(),["2","1","60%"]);
  await page.screenshot({path:join(output,"overview.png")});
  await page.locator(".lc-study-members article").first().getByRole("button",{name:"历史练习"}).click();
  await text("账号答题记录").waitFor();await click("关闭");
  await click("复习到期卡 · 1 张");
  assert.equal(await page.locator(".lc-reading-practice h3").innerText(),"已到期");
  await click("返回学习概览");
  await page.locator(".lc-study-members article").first().getByRole("button",{name:"移出学习"}).click();
  await button("暂无到期卡").waitFor();
  console.log("PASS reading ring and receipt, account dates, mastery, history and removal");
  await click("qa");await page.locator(".lc-qa-heading select").selectOption("model");
  const box=page.getByRole("textbox",{name:"问题",exact:true});
  const answerHeading=name=>page.locator(".lc-net-answer").getByRole("heading",{name,exact:true});
  await box.fill("第一问");await click("提问");await click("仅同意本次");
  await answerHeading("第一问").waitFor();assert.equal(sends[0].materials.library,"off");assert.equal(sends[0].model_selected,"model");
  await click("toggle access");await box.fill("第二问");await page.locator(".qa-configure").click();
  await page.getByRole("combobox",{name:"知识库材料"}).selectOption("manual");
  await page.getByRole("checkbox",{name:/背景资料/}).check();
  await page.getByRole("combobox",{name:"联网检索"}).selectOption("always");
  await page.getByRole("checkbox",{name:"知乎站内搜索"}).check();await click("应用");
  await click("提问");await click("同意并记住本账号");await answerHeading("第二问").waitFor();
  assert(agreed&&sends[1].use_saved_consent);
  assert.deepEqual(sends[1].materials,{library:"manual",web:"always",web_providers:["zhihu"],card_ids:[],pack_ids:[],background_card_ids:[cards.a[0].id]});
  await page.locator(".lc-qa-heading select").selectOption("");await box.fill("第三问");await click("提问");
  await answerHeading("第三问").waitFor();assert.equal(sends.length,3);assert.equal(sends[2].materials,undefined);
  const configure=page.locator(".qa-configure");
  await configure.click();
  const scope=page.getByRole("combobox",{name:"生效范围"});
  await scope.selectOption("count");
  const count=page.getByRole("spinbutton",{name:"提问次数"});
  await count.fill("101");assert(await button("应用").isDisabled());
  await count.fill("2");await page.getByRole("checkbox",{name:/背景资料/}).check();
  await page.getByRole("combobox",{name:"联网检索"}).selectOption("always");
  await page.getByRole("checkbox",{name:"私有搜索"}).check();
  await page.screenshot({path:join(output,"sources.png")});
  await click("应用");
  await click("a");await click("qa");
  assert.match(await configure.innerText(),/剩余 2 次/);
  await page.locator(".qa-chosen").getByText("背景资料").waitFor();
  assert.deepEqual(lookups.at(-1),[cards.a[0].id]);
  const saved=await page.evaluate(()=>Object.entries(localStorage).find(([k])=>k.startsWith("cg.knowledge.question."))?.[1]);
  assert(saved.includes(customId)&&!saved.includes("背景资料"));
  for(const title of ["第四问","第五问"]){
    await box.fill(title);await click("提问");await answerHeading(title).waitFor();
    assert.deepEqual(sends.at(-1).materials.custom_api_ids,[customId]);
    assert.deepEqual(sends.at(-1).materials.background_card_ids,[cards.a[0].id]);
    assert.deepEqual(sends.at(-1).materials.web_providers,[]);
  }
  assert.doesNotMatch(await configure.innerText(),/剩余/);
  await configure.click();await scope.selectOption("permanent");
  await page.getByRole("combobox",{name:"知识库材料"}).selectOption("off");await click("应用");
  await click("a");await click("qa");
  assert.match(await configure.innerText(),/长期/);
  await configure.click();await click("恢复入口设置");assert.doesNotMatch(await configure.innerText(),/长期/);
  await configure.click();await scope.selectOption("permanent");
  await page.getByRole("combobox",{name:"知识库材料"}).selectOption("manual");
  await page.getByRole("checkbox",{name:/春天资料包/}).check();await click("应用");
  packLocked=true;
  await click("a");await click("qa");await box.fill("不可发送");
  await page.locator(".qa-materials").getByRole("alert").filter({hasText:"已锁定"}).waitFor();
  assert.deepEqual(lookups.at(-1),[packId]);
  assert(await button("提问").isDisabled());
  await configure.click();
  assert(await button("应用").isDisabled());
  const badPack=page.getByRole("checkbox",{name:/春天资料包.*包含锁定/});
  await badPack.uncheck();
  assert(await badPack.isDisabled());
  await click("恢复入口设置");assert.equal(sends.length,5);
  console.log("PASS background cards, saved title lookup, locked pack rejection, custom search, counted and device scopes, reset to defaults");
  await click("撤回账号同意");await page.locator(".qa-forget").waitFor({state:"hidden"});assert(!agreed);
  await page.locator(".lc-net-list button").first().click();await text("以往回答").waitFor();
  await page.screenshot({path:join(output,"qa.png")});
  console.log("PASS model and picture controls, scoped materials and account consent");
  await click("cards");
  const tile=page.locator(".lc-card-tile").first();
  await tile.locator(".lc-card-keywords").waitFor();assert.equal(await tile.locator(".lc-card-keywords span").count(),3);
  assert.equal(await page.locator(".lc-card-tile").last().locator(".lc-card-keywords").count(),0);
  await tile.getByText("熟练度 40%").waitFor();
  const meter=tile.locator(".lc-card-progress i");
  assert((await meter.boundingBox()).width>90);
  await tile.getByRole("button",{name:/加入学习/}).click();
  await tile.getByRole("button",{name:/移出学习/}).waitFor();
  assert(cards.personal[0].enabled);
  await tile.getByRole("button",{name:/移出学习/}).click();
  await tile.getByRole("button",{name:/加入学习/}).waitFor();
  assert(!cards.personal[0].enabled);
  assert.equal(await page.locator(".lc-card-tile").count(),4);
  const body=tile.locator(".lc-card-body p"),bounds=await body.boundingBox();
  await page.mouse.move(bounds.x+6,bounds.y+8);await page.mouse.down();
  await page.mouse.move(bounds.x+95,bounds.y+8,{steps:6});await page.mouse.up();
  assert(await page.evaluate(()=>window.getSelection().toString().length>0));
  assert.equal(await page.evaluate(()=>window.writes.length),0);
  await page.evaluate(()=>window.getSelection().removeAllRanges());
  await body.click();assert.equal(await page.evaluate(()=>window.writes.at(-1)?.read),"tile0");
  const neighbor=await page.locator(".lc-card-tile").nth(1).boundingBox();
  await tile.locator(".lc-card-fold").click();await tile.locator(".lc-card-body").waitFor({state:"hidden"});
  assert.deepEqual(await page.locator(".lc-card-tile").nth(1).boundingBox(),neighbor);
  await tile.locator(".lc-card-fold").click();await tile.locator(".lc-card-body").waitFor();
  await tile.getByRole("button",{name:/编辑卡片/}).click();await page.getByLabel("卡片正文").fill("改过的正文");await click("保存");
  assert.equal(await page.evaluate(()=>window.writes.at(-1).content),"改过的正文");
  await tile.getByRole("button",{name:/放入卡片包/}).click();
  await page.getByRole("button",{name:/工程包/}).waitFor();
  await page.getByRole("button",{name:/山河/}).click();
  await page.getByRole("dialog").waitFor({state:"hidden"});assert.equal(operations.at(-1).action,"packCard");
  await tile.locator(".lc-project-send").click();
  await page.getByRole("combobox",{name:/发送给好友/}).waitFor();
  await button("复制到团队").waitFor();await button("加入个人画布").waitFor();await button("分享到广场").waitFor();
  assert.equal(await page.getByRole("dialog").getByText(/隐私锁/).count(),0);await click("关闭");
  const engineeringLock=page.locator(".lc-card-tile").nth(2).locator(".lc-project-lock");
  assert.equal(await engineeringLock.getAttribute("aria-keyshortcuts"),null);
  assert.doesNotMatch(await engineeringLock.getAttribute("title"),/强锁/);
  await tile.locator(".lc-project-lock").press("Shift+Enter");
  assert.equal(await page.evaluate(()=>window.writes.at(-1).mode),"strong");
  const lockTarget=tile.locator(".lc-project-lock");
  const pressed=await lockTarget.boundingBox();
  const beforeHold=await page.evaluate(()=>window.writes.length);
  await page.mouse.move(pressed.x+8,pressed.y+8);await page.mouse.down();
  await page.waitForFunction(count=>window.writes.length>count,beforeHold);await page.mouse.up();
  assert.equal(await page.evaluate(()=>window.writes.at(-1).mode),"strong");
  assert.equal(operations.filter(o=>o.action==="privacy").length,0);
  const changed=page.waitForResponse(response=>response.url().endsWith("/api/online/manage")&&response.request().postDataJSON().action==="privacy");
  await lockTarget.click();await changed;
  assert.equal(operations.at(-1).action,"privacy");assert.equal(operations.at(-1).body.locked,true);
  for(const width of [1440,920,520,390]){
    await page.setViewportSize({width,height:940});
    await page.screenshot({path:join(output,"cards-"+width+".png")});
    assert(await tile.evaluate(node=>node.getBoundingClientRect().right<=innerWidth+1));
  }
  assert.deepEqual(errors,[]);assert.deepEqual(unknown,[]);
  console.log("PASS card keywords, fold, edit, packs, destinations, lock and responsive widths");
}catch(error){
  if(page){
    await page.screenshot({path:join(output,"failure.png")}).catch(()=>{});
    console.error(await page.locator("body").innerText().then(text=>text.slice(0,900)).catch(()=>""),errors,unknown);
  }
  throw error;
}finally{await browser?.close();await server.close();}
