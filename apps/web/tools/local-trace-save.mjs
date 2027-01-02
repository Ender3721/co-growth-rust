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
const out=join(root,".tmp","trace-save");
await mkdir(out,{recursive:true});
const data=await mkdtemp(join(out,"profile-"));
const device={id:"a".repeat(32),account:randomUUID(),personal:true,online:true,name:"小林",until:Date.now()+86400000};
const posts=["canvas","graph","card"].map((kind,i)=>({
  id:randomUUID(),kind,version:3,title:["林间观察日记","四季联图","湿地笔记"][i],author:"南风",
  created_at:"2026-12-29T05:31:00Z",available:true,status:"published",saved:i===0,save_count:i===0?1:0,
  introduction:"从分享保存一份可以独立修改的内容",excerpt:"记录一次自然观察"
}));
function draft(kind,title){
  const count=kind==="canvas"?270:kind==="graph"?4:1;
  const nodes=Array.from({length:count},(_,i)=>({id:"n"+i,type:"note",title:i?"观察 "+i:title,content:"已保存的"+title+"正文 "+i,
    x:i%18*300,y:Math.floor(i/18)*165,width:230,height:108}));
  const edges=nodes.slice(1).map((node,i)=>({id:"edge"+i,source:nodes[i].id,target:node.id,directed:true,label:"关联"}));
  return {title,nodes,edges};
}
const copies=new Map(),requests=[],saves=[];
let lag=false;
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,"http://127.0.0.1");
  const path=url.pathname.replace("/api/v1/devices/","");
  let raw="";
  for await(const part of req)raw+=part;
  const input=raw?JSON.parse(raw):{};
  requests.push(req.method+" "+path);
  const reply=(json,status=200)=>{res.writeHead(status,{"content-type":"application/json"});res.end(JSON.stringify(json));};
  if(path==="start")return reply({id:device.id,code:"1234-5678",proof:"s".repeat(43),interval:2});
  if(path==="exchange")return reply({...device,token:"dv1."+"p".repeat(43)});
  if(path==="current")return reply(device);
  if(path==="sync")return reply({items:[...copies.values()].filter(x=>!lag||x.kind!=="card").map(({id,kind})=>({kind,id,version:1,stamp:"1"})),
    favorites:[],cardPins:[],activity:[],privacy:{cards:[],objects:[],graphNodes:[]},cardLocations:[]});
  if(path==="sync/read"){
    const item=[...copies.values()].find(c=>c.id===input.id&&c.kind===input.kind);
    if(item)return reply({kind:item.kind,id:item.id,version:1,stamp:"1",draft:draft(item.kind,item.title)});
  }
  if(path==="/api/traces")return reply({posts:url.searchParams.get("tab")==="saved"?posts.filter(p=>p.saved):posts,next:null});
  const post=posts.find(p=>path.startsWith("/api/traces/"+p.id));
  if(post&&path.endsWith("/import")){
    saves.push({post:post.id,input,method:req.method});
    if(req.method!=="POST"||JSON.stringify(input)!==JSON.stringify({version:post.version}))return reply({error:"trace_import_changed"},409);
    const previous=copies.get(post.id);
    const copy=previous??{kind:post.kind,id:randomUUID(),title:post.title};
    copies.set(post.id,copy);post.saved=true;post.saved_version=post.version;
    return reply({id:copy.id,kind:copy.kind,already_created:!!previous,team_id:"personal"},previous?200:201);
  }
  if(post)return reply({...post,snapshot:{kind:post.kind,...draft(post.kind,post.title)}});
  return reply({error:"unexpected"},404);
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
const nav=name=>page.locator("#app-sidebar").getByRole("button",{name,exact:true}).click();
const trace=page.locator(".lc-online");
const button=name=>trace.getByRole("button",{name,exact:true});
try{
  let target="",s="";
  for await(const chunk of proc.stdout.iterator({destroyOnReturn:false})){
    s+=chunk;target=s.match(/http:\/\/127\.0\.0\.1:\d+\/#unlock=[0-9a-f-]{72}/)?.[0];
    if(target)break;
  }
  assert(target);
  await page.goto(target);
  await page.getByRole("button",{name:"登录并同步"}).click();
  for(const [i,p] of [posts[2],posts[1],posts[0]].entries()){
    await nav("痕迹广场");
    await trace.locator(".lc-trace-open").first().waitFor();
    if(p.kind==="canvas")await button("我的保存").click();
    await button("查看痕迹 "+p.title).click();
    const dialog=trace.getByRole("dialog",{name:p.title,exact:true});
    await dialog.locator(".lc-trace-article").waitFor();
    if(p.kind==="canvas")await dialog.locator('.react-flow__node[data-id="n269"]').waitFor();
    assert.equal(await trace.getByRole("button",{name:/构建空间|收藏/}).count(),0);
    lag=i===0;
    await dialog.getByRole("button",{name:"保存到个人空间",exact:true}).click();
    await trace.getByText(lag?/本机尚未同步/:/已同步到本机/).waitFor();
    await shot(p.kind+(lag?"-pending":"-saved"));
    lag=false;
    await dialog.getByRole("button",{name:"打开我的副本",exact:true}).click();
    await trace.waitFor({state:"detached"});
    await page.getByText(p.title,{exact:true}).first().waitFor();
    assert.equal(saves.length,i+1);
    assert.equal(copies.size,i+1);
    assert.equal(saves[i].post,p.id);
    assert.deepEqual(saves[i].input,{version:3});
    assert.equal(saves[i].method,"POST");
    await shot(p.kind+"-opened");
    if(p.kind!=="canvas"){
      await page.keyboard.press("Escape");
      await page.locator(".lc-reader").waitFor({state:"hidden"});
    }
    console.log("PASS opened",p.kind,"nodes",draft(p.kind,p.title).nodes.length);
  }
  assert(!requests.some(item=>item.includes("bookmark")||item.includes("sync/write")));
  assert.deepEqual(errors,[]);
  console.log("PASS real SQLite, retries, 270 node canvas, no draft uploads");
}catch(e){
  console.error(errors,requests.slice(-8),(await page.locator("body").innerText()).slice(0,550));
  await shot("failure");throw e;
}finally{
  await browser.close();server.close();if(proc.exitCode===null){const done=once(proc,"exit");proc.kill();await done;}
}
