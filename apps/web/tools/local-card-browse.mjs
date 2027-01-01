// Run after pnpm build. Exercise the debug binary, including the real
// authorized SQLite download, against a disposable loopback-only device API.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {once} from "node:events";
import {mkdir,mkdtemp} from "node:fs/promises";
import {createServer} from "node:http";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {chromium,webkit} from "playwright";

const root=fileURLToPath(new URL("../../../",import.meta.url));
const out=join(root,".tmp","card-browse");
await mkdir(out,{recursive:true});
const data=await mkdtemp(join(out,"profile-"));
const device={id:"a".repeat(32),account:randomUUID(),personal:true,online:false,name:"小林",until:Date.now()+86400000};
const types=["learning","learning","learning","learning","learning","work_orientation","basic_info","experience","speech_style"];
const titles=["整理一周的学习笔记","把大问题拆成几个小问题","用示例理解新概念","从图解开始","复盘和练习","工作中的取舍","个人简介","第一次参展","日常说话习惯"];
const items=Array.from({length:43},(_,i)=>({kind:"card",id:"card-"+i,version:1,stamp:"1"}));
const graph={kind:"graph",id:"graph-1",version:1,stamp:"1"};
const gem={ready:true,appearance:{work:"cognitive",mode:"analogous",shape:"octagon",proportion:"broad",facets:"balanced",corners:"soft",reflection:"split"},activity:{level:2}};
const library={types:types.map((type,i)=>({id:items[i].id,type})).concat({id:items[12].id,type:"engineering"}),
  packs:[{id:"first",name:"阅读笔记",cards:["card-11","card-10"]},{id:"second",name:"实验笔记",cards:["card-12"]}],gem};
const requests=[];
let libraryEnabled=false;
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,"http://127.0.0.1");
  const path=url.pathname.replace("/api/v1/devices/","");
  let raw="";
  for await(const part of req)raw+=part;
  const input=raw?JSON.parse(raw):{};
  requests.push(path);
  const reply=json=>{res.writeHead(200,{"content-type":"application/json"});res.end(JSON.stringify(json));};
  if(path==="start")return reply({id:device.id,code:"1234-5678",proof:"s".repeat(43),interval:2});
  if(path==="exchange")return reply({...device,token:"dv1."+"p".repeat(43)});
  if(path==="current")return reply(device);
  if(path==="sync")return reply({
    items:[...items,graph],favorites:[],cardPins:[],objectDates:true,activity:[],
    privacy:{cards:["card-9"],objects:[],graphNodes:[]},
    cardLocations:[{kind:"graph",card:"card-10",target:graph.id,node:"one"}],
    ...(libraryEnabled&&url.searchParams.get("library")==="1"?{library}:{})
  });
  if(path==="sync/dates")return reply({items:input.items.map(item=>{
    const n=Number(item.id.split("-")[1]);
    return {...item,createdAt:1730000000000+n*86400000,updatedAt:1740000000000-n*86400000};
  })});
  if(path==="sync/read"){
    const i=Number(input.id.split("-")[1]);
    const title=input.kind==="graph"?"复习路线":titles[i]??({9:"保密笔记",10:"安静的书房",11:"竹林手记",12:"工程记录",42:"阿尔法"})[i]??"观察记录 "+i;
    const content=i===9?"不可显示的私有正文".repeat(160):i<9?"先列出想弄懂的问题，再用自己的话讲清楚。":i===37?"长篇记录".repeat(210):"阅读完一节后，记录一条新的发现。".repeat(1+i%4);
    return reply({...(input.kind==="graph"?graph:items[i]),draft:{title,nodes:[{id:"one",type:"note",title,content,x:0,y:0}],edges:[]}});
  }
  res.writeHead(404);res.end("{}");
});
server.listen(0,"127.0.0.1");await once(server,"listening");
const engine=process.env.CG_CARD_BROWSER==="webkit"?webkit:chromium;
const browser=await engine.launch({headless:true,...(engine===chromium&&process.platform==="win32"?{channel:"msedge"}:{}),
  ...(engine===webkit&&process.env.WEBKIT_BIN?{executablePath:process.env.WEBKIT_BIN}:{})});
const exe=join(root,"target","debug",process.platform==="win32"?"co-growth-local.exe":"co-growth-local");
const proc=spawn(exe,[],{cwd:data,env:{...process.env,CO_GROWTH_PORT:"0",CO_GROWTH_NO_OPEN:"1",CO_GROWTH_DATA:data,CO_GROWTH_TEST_PORT:String(server.address().port)},windowsHide:true,stdio:["ignore","pipe","inherit"]});
const page=await browser.newPage({viewport:{width:1440,height:900},locale:"zh-CN"});
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
page.on("response",r=>{if(r.status()>=400)console.log(r.status(),new URL(r.url()).pathname);});
page.setDefaultTimeout(12000);
const shot=async name=>page.screenshot({path:join(out,engine.name()+"-"+name+".png")});
const projects=page.locator('.lc-projects[data-kind="card"]');
const pick=name=>projects.getByRole("combobox",{name,exact:true});
const ready=()=>projects.locator('.canvas-project-grid[aria-busy="false"]').waitFor({state:"attached"});
const title=()=>projects.locator("#projects-title").innerText();
const first=()=>projects.locator("article h3").first().innerText();
const select=async(name,choice)=>{await pick(name).selectOption(choice);await ready();};
try{
  let target="",s="";
  for await(const chunk of proc.stdout.iterator({destroyOnReturn:false})){
    s+=chunk;target=s.match(/http:\/\/127\.0\.0\.1:\d+\/#unlock=[0-9a-f-]{72}/)?.[0];
    if(target)break;
  }
  assert(target);
  await page.goto(target);
  await page.getByRole("button",{name:"登录并同步"}).click();
  await page.locator("#app-sidebar").getByRole("button",{name:"卡片",exact:true}).click();
  await ready();
  console.log("initial",await title());
  assert.equal(await projects.getByRole("link",{name:/语义宇宙/}).count(),0);
  assert.equal(await pick("视图").locator('option[value="cluster"]').count(),1);
  await shot("list");
  await select("分类","personal");
  await projects.getByText(/同步个人空间后/).waitFor();
  const reads=requests.filter(r=>r==="sync/read").length;
  libraryEnabled=true;
  await projects.getByRole("button",{name:/刷新个性宝石/}).click();
  await projects.getByText("星河紫",{exact:true}).waitFor();
  assert.equal(requests.filter(r=>r==="sync/read").length,reads);
  assert(!requests.includes("sync/write"));
  assert.equal(await title(),"5 张学习倾向卡");
  await shot("personal");
  await projects.locator(".lc-card-types button").first().click();await ready();
  assert.equal(await title(),"9 张个人卡");
  await select("卡片排序","title-desc");assert.equal(await title(),"9 张个人卡");
  await select("卡片排序","original");
  await projects.getByRole("button",{name:/工作取向卡/}).click();await ready();
  assert.equal(await title(),"1 张工作取向卡");
  await select("分类","content");
  await projects.getByRole("button",{name:/工程卡/}).click();await ready();
  assert.equal(await first(),"工程记录");
  await select("分类","all");
  await select("卡片排序","title-asc");assert.equal(await first(),"阿尔法");
  await projects.getByRole("button",{name:/下一页/}).click();await ready();
  assert.equal(await pick("卡片排序").inputValue(),"title-asc");
  assert.equal(await projects.locator("article h3").last().innerText(),"竹林手记");
  await select("卡片排序","length-desc");assert.equal(await first(),"观察记录 37");
  // A locally materialized member of the imported graph has a fresh creation
  // date. Compare source cards using the service's original timestamps.
  await select("卡片排序","created-desc");
  assert.equal((await projects.locator("article h3").allInnerTexts()).filter(x=>x!=="复习路线")[0],"阿尔法");
  await select("卡片排序","created-asc");assert.equal(await first(),titles[0]);
  await select("卡片排序","updated-asc");assert.equal(await first(),"阿尔法");
  await select("卡片排序","original");
  await select("视图","packs");assert.equal(await first(),"竹林手记");
  await select("卡片包","second");assert.equal(await first(),"工程记录");
  await select("视图","linked");await projects.getByRole("heading",{name:"安静的书房"}).waitFor();
  assert.equal(await projects.locator("article").count(),1);
  const pages=page.context().pages().length;
  await pick("视图").selectOption("cluster");
  const universe=page.locator('dialog.mg-dialog[data-page="universe"]');
  await universe.getByText("确认当前账号",{exact:true}).waitFor();
  assert.equal(await universe.getByRole("link").count(),0);
  assert.equal(page.context().pages().length,pages);
  await universe.getByRole("button",{name:"关闭",exact:true}).click();
  assert.equal(await pick("视图").inputValue(),"linked");
  await select("视图","list");
  await select("分类","unplaced");
  await projects.getByRole("button",{name:"收起全部卡片"}).click();
  assert.equal(await projects.locator(".lc-card-body").count(),0);
  await pick("显示列数").selectOption("3");
  await shot("fold");
  await projects.getByRole("button",{name:"展开全部卡片"}).click();
  await projects.locator(".lc-card-body").first().waitFor();
  await shot("unplaced");
  for(const width of [1150,850,480,390]){
    await page.setViewportSize({width,height:820});
    await shot("list-"+width);
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  }
  await page.evaluate(()=>{
    Object.defineProperty(navigator,"onLine",{value:false,configurable:true});
    window.dispatchEvent(new Event("offline"));
  });
  const requestCount=requests.length;
  await select("分类","personal");
  await projects.getByText("星河紫",{exact:true}).waitFor();
  assert(!await pick("视图").locator('option[value="cluster"]:enabled').count());
  assert(!await projects.locator(".personal-gem-heading button:enabled").count());
  await shot("offline");
  assert.equal(requests.length,requestCount);
  assert.deepEqual(errors,[]);
  console.log("PASS account download, legacy upgrade without redownload, personal types, gem, packs, graph, global order, paging, fold, columns, in-app account confirmation, offline and responsive layouts");
}catch(e){
  console.error(errors,requests.slice(-8),(await page.locator("body").innerText()).slice(0,550));
  await shot("failure");throw e;
}finally{
  await browser.close();server.close();if(proc.exitCode===null){const done=once(proc,"exit");proc.kill();await done;}
}
