// Exercise the built WebView with disposable local data and synthetic online replies.
// The executable supplies the existing local session and module runtime. All remote
// operations are intercepted before they reach it. The desktop binary is never changed.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {mkdir,mkdtemp,readFile} from "node:fs/promises";
import path from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";

const root=fileURLToPath(new URL("../../../",import.meta.url));
const dist=path.join(root,"apps/web/dist"),out=path.join(root,".tmp/recording-home");
await mkdir(out,{recursive:true});
const data=await mkdtemp(path.join(out,"fixture-"));
const exe=process.env.CG_DESKTOP_CLIENT||path.join(root,"target/debug/co-growth-local.exe");
const daemon=spawn(exe,[],{cwd:data,windowsHide:true,env:{...process.env,CO_GROWTH_DATA:data,CO_GROWTH_NO_OPEN:"1",CO_GROWTH_PORT:"0"},stdio:["ignore","pipe","pipe"]});
const browser=await chromium.launch({headless:true,channel:process.env.PLAYWRIGHT_CHANNEL||"msedge"});
const page=await browser.newPage({viewport:{width:1440,height:920},locale:"zh-CN"});
page.setDefaultTimeout(9000);
const actions=[],errors=[],messages=[],drafts=[],pages=[];
const personal={id:"persona",name:"小林的个人空间",type:"personal",role:"owner",member_count:1};
const team={id:"team",name:"设计团队",type:"organization",role:"admin",member_count:3};
const readOnly={id:"guest",name:"共享团队",type:"organization",role:"viewer",member_count:1};
const device={id:"fixture",name:"小林",account:"tester",spaceName:personal.name,personal:true,resumable:true,online:true,until:Date.now()+86400000};
const peers=Array.from({length:10},(_,i)=>({id:"peer"+i,name:"朋友"+i,status:"accepted",version:2,unread:0,can_chat:true,has_history:true}));
const views=Array.from({length:7},(_,i)=>({id:"v"+i,object:"v"+i,title:"项目 "+i,count:1,updated:Date.now()-i*1000,version:1}));
const overview={counts:{card:245,canvas:325,graph:7},recentCards:["c5","c3","c9","c7","c2","c4"],recentCanvases:["v3","v1","v2","v6","v5","v0"]};
let rejectSend=true;
const plans=[];
const byName=(name,scope=page)=>scope.getByRole("button",{name,exact:true}).first();
const nav=async name=>byName(name,page.locator("#app-sidebar")).click();
const shot=async name=>{await page.waitForTimeout(160);await page.screenshot({path:path.join(out,name+".png")});};
page.on("pageerror",e=>errors.push(e.stack||e.message));page.on("dialog",dialog=>dialog.accept());
try{
  let target="",output="";
  for await(const chunk of daemon.stdout.iterator({destroyOnReturn:false})){
    output+=chunk;
    target=output.match(/http:\/\/127\.0\.0\.1:\d+\/#unlock=[0-9a-f-]{72}/)?.[0]||"";
    if(target)break;
  }
  assert.ok(target,"isolated desktop failed to start");
  const base=new URL(target).origin;
  await page.route("**/*",async route=>{
    const request=route.request(),url=new URL(request.url()),p=url.pathname;
    if(url.origin!==base){errors.push("unexpected external request");return route.abort();}
    const send=json=>route.fulfill({json});
    if(!p.startsWith("/api/")){
      const name=path.resolve(dist,"."+(p==="/"?"/index.html":decodeURIComponent(p)));
      if(!name.startsWith(dist+path.sep))return route.abort();
      return route.fulfill({path:name}).catch(()=>route.abort());
    }
    if(p==="/api/session")return send({device});
    if(p==="/api/session/online")return send({workspace:true,online:true});
    if(p.startsWith("/api/session/sync"))return p.endsWith("/progress")?route.fulfill({contentType:"application/json",body:"null"}):
      send({online:true,uploaded:0,downloaded:0,pending:0,skipped:0,conflicts:[],copies:[],issues:[],lastSync:Date.now(),direction:"both"});
    if(p==="/api/runtime"){
      const data=await(await route.fetch()).json();
      data.enabled=[...new Set([...data.enabled,"device.sync","device.login","online.gateway","friends.chat"])];
      data.network=["device.sync","online.gateway","friends.chat"];
      return send(data);
    }
    if(p.startsWith("/api/spaces/personal/views/")){
      const id=p.split("/").pop();return send({canvas:{id,title:"本地画布",canvas_type:"unified",permission:"owner",version:1},nodes:[],edges:[]});
    }
    if(p==="/api/spaces/personal/catalog"){
      const original=await(await route.fetch()).json();
      return send({...original,views,overview,activity:[],accountActivity:[]});
    }
    if(p==="/api/spaces/personal/projects"&&url.searchParams.has("ids")){
      const ids=JSON.parse(url.searchParams.get("ids")),kind=url.searchParams.get("kind");pages.push({kind,ids});
      const items=ids.map(id=>({id,version:1,view:kind==="canvas"?id:null,title:kind==="card"?"笔记 "+id:"项目 "+id[1],
        updated:Date.now(),locations:1,count:1,pinned:false,favorite:false,
        preview_nodes:[{id:"n",x:0,y:0,width:120,height:66,title:"标题 "+id}],preview_edges:[]}));
      return send({items,offset:0,total:items.length,limit:24,kind,space:"personal"});
    }
    if(p==="/api/online/manage"){
      const {action,id,target,query,body}=request.postDataJSON();actions.push(action);
      const ok=data=>send({ok:true,data});
      if(action==="workspaces")return ok({workspaces:[personal,team,readOnly]});
      if(action==="members"){
        const n=id===team.id?3:1;
        return ok({members:Array.from({length:n},(_,i)=>({id:i===1?"tester":id+i,email:"user"+i+"@example.invalid",role:i===0?"owner":i===1?"admin":"editor",display_name:"成员 "+i}))});
      }
      if(action==="personalCards"||action==="teamCards"){
        const limit=Number(query.limit),offset=Number(query.offset);
        const count=action==="personalCards"?245:id===team.id?304:1;
        return ok({cards:Array.from({length:Math.min(limit,count-offset)},(_,i)=>({id:"c"+(offset+i),title:"笔记 "+(offset+i),
          card_type:i===5?"engineering":"knowledge",owner_name:"小林",source:"manual"})),has_more:count>offset+limit,next_offset:offset+limit,shared_card_ids:[]});
      }
      if(action==="canvases")return ok({canvases:Array.from({length:query.team_id===personal.id?325:3},(_,i)=>({id:"v"+i,title:"项目 "+i,node_count:0}))});
      if(action==="canvas")return ok({canvas:{title:"项目"},nodes:[],edges:[]});
      if(action==="gem")return ok({gem:{ready:false,missing:["personality"]},preferences:{anonymous:false}});
      if(action==="gems")return ok({gems:[]});
      if(action==="friendFile")return ok({bytes:Buffer.from("文件正文").toString("base64")});
      if(action==="sharePersonalCard")return ok({ok:true,is_shared:body.enabled});
      return ok({});
    }
    if(p==="/api/online"){
      const req=request.postDataJSON();
      if(req.action==="plans")return send({plans});
      if(req.action==="friends")return send({user_id:"tester",code:"0123456789AB",relations:peers});
      if(req.action==="messages")return send({can_chat:!!peers.find(x=>x.id===req.id)?.can_chat,more:false,messages:messages.filter(x=>Number(x.id)>Number(req.after||0))});
      if(req.action==="friendSources")return send({sources:[{id:req.kind==="canvas"?"imported-canvas":"asset",kind:req.kind,title:"来源"+req.kind}]});
      if(req.action==="respond"){
        const peer=peers.find(x=>x.id===req.id);assert.equal(req.version,peer.version);
        Object.assign(peer,{version:peer.version+1,status:"removed",can_chat:false,blocked_by_me:req.decision==="block"});
        return send({ok:true});
      }
      if(req.action==="send"){
        drafts.push(req);
        if(rejectSend){rejectSend=false;return route.fulfill({status:409,json:{error:"conflict"}});}
        const item=req.source?{kind:req.source.kind,title:"已发"+req.source.kind}:{kind:"card",title:req.fileCard.name,size:Buffer.from(req.fileCard.bytes,"base64").length};
        const message={id:String(messages.length+1),client_id:req.client,body:req.body,sender_id:"tester",items:[item],created_at:new Date().toISOString()};
        messages.push(message);return send({message});
      }
      return send({});
    }
    return route.continue();
  });
  await page.goto(target);
  await page.locator(".lc-desktop .stat-band").waitFor();
  const expanded=page.locator(".dashboard-quick-column");
  for(const i of [1,2])await expanded.nth(i).locator(".dashboard-quick-cover").click();
  await expanded.nth(1).locator(".has-real-preview").first().waitFor();
  await expanded.nth(2).locator("h3").first().waitFor();
  assert.deepEqual(await expanded.nth(1).locator("h3").allTextContents(),overview.recentCanvases.map(i=>"项目 "+i[1]));
  assert.deepEqual(await expanded.nth(2).locator("h3").allTextContents(),overview.recentCards.map(i=>"笔记 "+i));
  assert.ok(pages.some(p=>p.kind==="canvas"&&p.ids.length===6));
  await page.locator(".plans-empty").waitFor();
  assert.doesNotMatch(await page.locator(".lc-overview").innerText(),/仅存本机|个人活动|本机版本|左右滑动|最近内容摘要|我的画布/);
  assert.deepEqual((await page.locator(".stat-band strong").allTextContents()).sort(),["245","325","7"]);
  assert.ok(await page.locator(".heatmap-scroll").evaluate(e=>["auto","scroll"].includes(getComputedStyle(e).overflowX)));
  for(const selector of [".brand-link.logo-only", ".product-intro"]){
    const link=page.locator(selector).first();
    assert.equal(await link.getAttribute("href"),"https://co-growth.cn/#vision");
    assert.equal(await link.getAttribute("target"),"_blank");
  }
  await shot("home");
  // A saved plan from a second client appears while this window remains in focus.
  plans.push({id:"fresh",version:2,title:"另一端的计划",notes:"",due_date:null,priority:"normal",completed:false});
  await page.locator(".plans-copy").getByText("另一端的计划",{exact:true}).waitFor({timeout:15000});
  await nav("空间");
  const main=page.locator(".lc-space-panel");
  await main.getByText("245",{exact:true}).waitFor();
  await main.getByText("325",{exact:true}).waitFor();
  await byName("个人卡片",main).click();
  await main.getByRole("searchbox").fill("239");await main.getByText("笔记 239",{exact:true}).waitFor();
  await byName("画布",main).click();
  await main.getByRole("searchbox").fill("324");await main.getByText("项目 324",{exact:true}).waitFor();
  await byName("预览",main).click();await main.getByText("空白画布",{exact:true}).waitFor();
  const select=name=>page.locator(".lc-space-choice").filter({hasText:name}).click();
  await select("设计团队");await main.getByText("304",{exact:true}).waitFor();
  await byName("添加成员",main).waitFor();
  await shot("team");
  await byName("知识库",main).click();
  await main.getByRole("searchbox").fill("303");await main.getByText("笔记 303",{exact:true}).waitFor();
  await byName("移出团队",main).waitFor();
  await select("共享团队");await main.getByText("共享团队",{exact:true}).waitFor();
  assert.equal(await byName("添加成员",main).count(),0);
  await byName("画布",main).click();assert.equal(await byName("新建团队画布",main).count(),0);
  await page.setViewportSize({width:390,height:820});await shot("space-small");
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.setViewportSize({width:1440,height:920});
  await nav("好友");
  const gems=page.locator(".lc-peer-jewel");
  await gems.first().waitFor();assert.equal(await gems.count(),6);
  await page.locator(".lc-my-gem").click();
  const gallery=page.locator("dialog.mg-dialog");await gallery.waitFor();
  await byName("关闭",gallery).click();
  await byName("展开好友宝石").click();assert.equal(await page.locator(".lc-peer-jewel").count(),10);
  await byName("查看 朋友8 的宝石").click();await byName("打开聊天").click();
  const composer=page.locator(".lc-net-compose");
  await composer.locator("textarea").fill("备注");
  await byName("画布",composer).click();await composer.getByText("来源canvas",{exact:true}).click();
  await byName("发送",composer).click();
  await page.getByText(/未发送「来源canvas」/).waitFor();
  assert.equal(await composer.locator("textarea").inputValue(),"备注");
  await byName("发送",composer).click();await page.getByText("已发canvas").waitFor();
  assert.deepEqual(drafts[0],drafts[1]);
  const attach=composer.locator("input[type=file]");
  const file={name:"笔记.txt",mimeType:"text/plain",buffer:Buffer.from("文件正文")};
  await attach.setInputFiles(file);await byName("移除分享内容",composer).click();assert.equal(drafts.length,2);
  await attach.setInputFiles(file);await byName("发送",composer).click();
  await page.locator(".lc-received").filter({hasText:"笔记.txt"}).click();
  const modal=page.locator("dialog.mg-dialog");
  await byName("预览",modal).click();await modal.getByText("文件正文",{exact:true}).waitFor();
  await byName("关闭",modal).click();
  await shot("friends");
  const bounds=async selector=>page.locator(selector).evaluateAll(elements=>elements.map(e=>{
    const {top,bottom,left,right,height}=e.getBoundingClientRect();return {top,bottom,left,right,height};
  }));
  const panes=await bounds(".lc-net-split > .lc-net-pane");
  const pair=await bounds(".lc-friend-add input,.lc-friend-add button");
  const code=await bounds(".lc-friend-code strong,.lc-friend-code button");
  assert.equal(panes.length,2);
  assert.ok(Math.abs(panes[0].top-panes[1].top)<2&&Math.abs(panes[0].bottom-panes[1].bottom)<2,JSON.stringify(panes));
  assert.ok(Math.abs(pair[0].height-pair[1].height)<2&&Math.abs(pair[0].top-pair[1].top)<2,JSON.stringify(pair));
  assert.ok(code[1].left-code[0].right<18&&code[1].left>=code[0].right,JSON.stringify(code));
  assert.equal(await page.locator(".lc-friend-code button").innerText(),"");
  console.log("PASS split panes, add form, friend code",JSON.stringify({panes,pair,code}));
  messages.push({id:String(messages.length+1),client_id:"cross-device",body:"另一端的新消息",sender_id:"peer8",created_at:new Date().toISOString()});
  await page.getByText("另一端的新消息",{exact:true}).waitFor();
  assert.equal(await page.getByText("另一端的新消息",{exact:true}).count(),1);
  const search=page.getByRole("searchbox",{name:"搜索好友"});
  await search.fill("不存在");await page.getByText("没有找到匹配的好友。").waitFor();await search.clear();
  for(const name of ["移除好友","屏蔽","解除屏蔽"]){
    await byName("管理与 朋友8 的关系").click();await byName(name).click();
    await page.getByText("当前只能查看历史记录。").waitFor();
    await page.waitForTimeout(130);
  }
  assert.equal(await composer.count(),0);
  assert.equal(await page.locator("input[type=password]").count(),0);
  await nav("首页");await page.locator(".stat-band").waitFor();
  assert.deepEqual(errors,[]);console.log("PASS local space and friends",actions);
}catch(error){
  await shot("failure").catch(()=>{});
  console.error(errors,actions.slice(-8),(await page.locator("body").innerText().catch(()=>"")).slice(-500));
  throw error;
}finally{await browser.close();daemon.kill();}
