import assert from "node:assert/strict";

// Black-box checks against the DOM and SVG geometry. No image comparison.
export async function checkMap(page,objects){
 const root=page.locator(".mm-root"),board=root.locator(".mm-board");
 const node=id=>board.locator('[data-module="'+id+'"]');
 const frame=board.locator('[data-group="信息对象"]');
 const btn=title=>root.locator('[title="'+title+'"]');
 const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))));
 const read=async()=>{await settle();return Promise.all(objects.map(id=>node(id).boundingBox()));};
 const drag=async(locator,dx,dy,cancel=false,at=.5)=>{
   const a=await locator.boundingBox();
   assert(a?.width&&a?.height);
   const x=a.x+a.width*at,y=a.y+a.height/2;
   await page.mouse.move(x,y);await page.mouse.down();
   await page.mouse.move(x+dx,y+dy,{steps:8});
   if(cancel)await page.keyboard.press("Escape");
   await page.mouse.up();await settle();
 };
 const all=root.locator(".mm-levels button").first();
 await all.click();await settle();
 const total=await board.locator(".mm-tile").count();
 assert(total>15);
 assert.equal(await node("canvas.selection").count(),0);
 assert.equal(await node("canvas.interaction").count(),1);
 assert.equal(await board.locator(".mm-band").count(),0);
 const sections=board.locator(".cg-envelope.mm-section");
 assert.equal(await sections.count(),5);
 assert.equal(await sections.locator(".cg-outline polygon:first-child").count(),5);
 const outline=g=>g.locator(".cg-outline polygon:first-child").evaluate(p=>Array.from(p.points,v=>[v.x,v.y]));
 assert.equal(await sections.locator(".cg-grip small").evaluateAll(ns=>ns.reduce((s,n)=>s+Number(n.textContent),0)),total);
 assert.equal(await page.getByRole("button",{name:/^(运行接线|代码引用|构建依赖)$/}).count(),0);
 for(const layer of ["core","base","extension"]){
   const tier=root.locator('.mm-levels [data-tier="'+layer+'"]');
   await tier.click();await settle();
   assert.equal(await board.locator(".mm-tile").count(),Number(await tier.locator("b").textContent()));
   assert.equal(await board.locator('.mm-tile:not([data-layer="'+layer+'"])').count(),0);
 }
 await all.click();await settle();
 assert.equal(await board.locator(".mm-tile").count(),total);
 for(const role of ["信息对象","交互","界面"])assert(await board.locator('[data-role="'+role+'"]').count()>0,role);
 assert.equal(await frame.locator(".canvas-group-resize").count(),4);
 const byTier=layer=>board.locator('.mm-tile[data-layer="'+layer+'"]').evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().y));
 const core=await byTier("core"),base=await byTier("base"),ext=await byTier("extension");
 assert(Math.min(...ext)<Math.min(...base)&&Math.min(...base)<Math.min(...core));
 assert(Math.max(...ext)>Math.max(...base)&&Math.max(...base)>Math.max(...core));
 const before=await read();
 assert(before.every(b=>Math.abs(b.y-before[0].y)<1));
 const paths=()=>board.locator(".react-flow__edge-path").evaluateAll(lines=>lines.map(p=>p.getAttribute("d")));
 const initial=await paths();
 const tier=board.locator(".mm-section.mm-base").first();
 const title=async()=>tier.locator(".cg-grip span").innerText();
 assert.equal(await title(),"基础模块");
 await tier.locator(".cg-grip").dblclick();
 const name=board.getByLabel("包络名称");
 await name.fill("  基础对象  ");await name.press("Enter");
 assert.equal(await title(),"基础对象");
 await tier.locator(".cg-rename").click();await name.fill("不要保存");await name.press("Escape");
 assert.equal(await title(),"基础对象");
 await btn("撤回排版").click();assert.equal(await title(),"基础模块");
 await btn("重做排版").click();assert.equal(await title(),"基础对象");
 await btn("撤回排版").click();
 const watch=async()=>board.evaluate(b=>{
   const ids=()=>[...b.querySelectorAll(".react-flow__edge[data-id]")].map(e=>e.dataset.id).sort().join("|");
   const baseline=ids();
   const watch={ticks:0,lost:0};
   function sample(){
     watch.ticks++;
     if(baseline!==ids())watch.lost++;
     watch.id=requestAnimationFrame(sample);
   }
   b.wires=watch;sample();
 });
 const verify=async()=>{
   const {ticks,lost}=await board.evaluate(b=>{cancelAnimationFrame(b.wires.id);return b.wires;});
   assert(ticks>1);assert.equal(lost,0,"missing wires during drag");
 };
 // Move a member across its peers. This changes the side of its wires,
 // then redraws both the custom envelope and its enclosing tier.
 await all.click();await settle();
 const left=(await frame.boundingBox()).x;
 const flat=await outline(frame);
 assert.equal(flat.length,4);
 const member=before[0],x=member.x+member.width*.4,y=member.y+member.height*.2;
 const dx=before.at(-1).x-member.x+member.width+18;
 await watch();
 await page.mouse.move(x,y);await page.mouse.down();
 await page.mouse.move(x+2,y);
 await page.mouse.move(x+dx,y-16,{steps:12});await settle();
 const angled=await outline(frame);
 assert(angled.length>4&&angled.some(([x,y],i)=>x!==angled[(i+1)%angled.length][0]&&y!==angled[(i+1)%angled.length][1]),
   "an offset member must create sloping sides during the drag");
 const header=await frame.locator(".cg-envelope-bar").boundingBox();
 assert(header.x>(await frame.boundingBox()).x+5,"the name follows the top edge of the hull");
 await page.mouse.up();await settle();
 assert.deepEqual(await outline(frame),angled);
 await verify();
 assert((await frame.boundingBox()).x>left+5);
 const newMember=(await read())[0],outer=await tier.boundingBox();
 assert(Math.abs(newMember.x-member.x-dx)<4,JSON.stringify({newMember,member,dx,outer}));
 assert(Math.abs((await read())[1].x-before[1].x)<2);
 assert(newMember.x+newMember.width<outer.x+outer.width);
 await btn("撤回排版").click();await settle();
 assert(Math.abs((await frame.boundingBox()).x-left)<2);
 assert.deepEqual(await outline(frame),flat);
 await watch();
 const origin=await tier.boundingBox();
 await drag(tier.locator(".cg-grip"),-44,13);
 await verify();
 assert(Math.abs((await tier.boundingBox()).x-origin.x+44)<2);
 await btn("撤回排版").click();await settle();
 await tier.locator(".cg-fold").click();
 assert.equal(await frame.count(),0);
 await tier.locator(".cg-fold").click();await settle();
 assert.equal(await frame.count(),1);
 await watch();
 await drag(frame.locator(".cg-grip"),28,24);
 const moved=await read();
 const compare=(a,b,dx=0,dy=0)=>a.forEach((v,i)=>{
   assert(Math.abs(v.x-b[i].x-dx)<2&&Math.abs(v.y-b[i].y-dy)<2&&Math.abs(v.width-b[i].width)<2&&Math.abs(v.height-b[i].height)<2,
     JSON.stringify({actual:v,before:b[i],dx,dy}));
 });
 compare(moved,before,28,24);
 assert.notDeepEqual(await paths(),initial,"wires must follow members");
 await drag(frame.locator(".canvas-group-resize.se"),53,30);
 const resized=await read();
 await verify();
 resized.forEach((v,i)=>assert(v.width>moved[i].width+2&&v.height>moved[i].height+2,JSON.stringify({v,before:moved[i]})));
 assert(resized.at(-1).x>moved.at(-1).x+12);
 await drag(frame.locator(".canvas-group-resize.nw"),18,14,true);compare(await read(),resized);
 const pinErrors=await board.locator(".mm-pin").evaluateAll(pins=>pins.flatMap(pin=>{
   const n=pin.closest(".mm-tile"),box=n.getBoundingClientRect(),p=pin.getBoundingClientRect(),side=pin.dataset.side;
   const center=["top","bottom"].includes(side)?p.y+p.height/2:p.x+p.width/2;
   return Math.abs(center-box[side])<3?[]:[[n.dataset.module,side,center-box[side]]];
 }));
 assert.deepEqual(pinErrors,[]);
 await btn("撤回排版").click();compare(await read(),moved);
 await btn("重做排版").click();compare(await read(),resized);
 await btn("撤回排版").click();await btn("撤回排版").click();compare(await read(),before);
 await frame.locator(".cg-fold").click();
 assert.equal(await node(objects[0]).count(),0);
 await frame.locator(".cg-fold").click();compare(await read(),before);
 await frame.locator(".cg-grip").click();await settle();
 await page.keyboard.press("Control+g");await settle();
 assert.equal(await frame.count(),0);
 await page.keyboard.press("Control+g");await settle();
 assert.equal(await board.locator(".cg-envelope:not(.mm-section)").count(),1);
 assert.equal(await sections.count(),5);
 const custom=board.locator(".cg-envelope:not(.mm-section)");
 await custom.locator(".cg-rename").click();await name.fill("自定义对象");await name.press("Enter");
 assert.equal(await custom.locator(".cg-grip span").innerText(),"自定义对象");
 await btn("重置排版").click();await all.click();await settle();
 const kernel=node("runtime");
 await kernel.dispatchEvent("dblclick");await settle();
 await kernel.evaluate(el=>{
   el.dataset.iconClicks="0";
   el.querySelector(".mm-icon").addEventListener("click",()=>{el.dataset.iconClicks="1";},{once:true});
 });
 for(const [part,at] of [[".mm-icon",.5],[".mm-name",.5],[".mm-ports span",.5],[".mm-ports",.8]]){
   const start=await kernel.boundingBox();
   await drag(kernel.locator(part),32,16,false,at);
   const end=await kernel.boundingBox();
   assert(Math.abs(end.x-start.x-32)<=5&&Math.abs(end.y-start.y-16)<=4,JSON.stringify({part,start,end}));
   assert.equal(await kernel.getAttribute("data-icon-clicks"),"0","a drag must not open details");
   await btn("撤回排版").click();await settle();
   assert(Math.abs((await kernel.boundingBox()).x-start.x)<2);
 }
 await kernel.locator(".mm-icon").click();
 assert.equal(await kernel.getAttribute("data-icon-clicks"),"1","a click still opens details");
 await all.click();await settle();
 await root.getByRole("button",{name:"全部依赖",exact:true}).click();await settle();
 const edges=await paths();assert(edges.length>=initial.length);
 assert(edges.every(d=>d&&!d.includes("NaN")));
 await btn("适应全图").click();await settle();
 await checkWires(page,board,settle);
 await root.getByRole("button",{name:"全部依赖",exact:true}).click();
 console.log("PASS layers, objects, live ports, move, resize, Escape, undo, redo, fold and group",total,edges.length);
}

async function checkWires(page,board,settle){
 const links=board.locator(".react-flow__edge[data-id]"),panel=board.locator(".mm-edge");
 const keys=()=>links.evaluateAll(rows=>rows.map(r=>r.dataset.id));
 const before=await keys(),fixed=before.findIndex(k=>JSON.parse(k)[2]===null);
 assert(fixed>=0);
 await links.nth(fixed).dispatchEvent("contextmenu");await panel.waitFor();
 assert.equal(await panel.locator(".mm-options").count(),0);
 await page.keyboard.press("Delete");
 const review=page.locator(".run-review[open],.wire-confirm[open]");
 assert.equal(await review.count(),0);
 await page.keyboard.press("Escape");await panel.waitFor({state:"hidden"});
 const choice=await links.evaluateAll(rows=>{
   for(const [i,g] of rows.entries()){
     if(!JSON.parse(g.dataset.id)[2])continue;
     const path=g.querySelector(".react-flow__edge-path");
     for(const t of [.45,.6,.3,.8]){
       const p=path.getPointAtLength(path.getTotalLength()*t).matrixTransform(path.getScreenCTM());
       if(document.elementFromPoint(p.x,p.y)?.closest(".react-flow__edge")===g)return {i,x:p.x,y:p.y};
     }
   }
 });
 assert(choice,"No adjustable wire is reachable");
 const {i,x,y}=choice;
 const cancel=async()=>{
   await review.waitFor({timeout:5500});
   const action=await review.locator("h2").textContent();assert.match(action,/断开/);
   await review.getByRole("button",{name:"取消",exact:true}).click();
   await review.waitFor({state:"hidden"});await settle();
   assert.deepEqual(await keys(),before);
   return action;
 };
 await page.mouse.click(x,y,{button:"right"});await panel.waitFor();
 await panel.locator('[aria-keyshortcuts="Delete"]').click();
 const viaMenu=await cancel();
 await links.nth(i).press("Enter");await panel.waitFor();
 await page.keyboard.press("Delete");assert.equal(await cancel(),viaMenu);
 await links.nth(i).dispatchEvent("click");await panel.waitFor();
 const anchor=links.nth(i).locator(".react-flow__edgeupdater-source");
 await anchor.waitFor({timeout:2000});
 const start=await anchor.evaluate(el=>{
   const b=el.getBoundingClientRect();
   for(const x of [0,1,-1,2,-2,3,-3,4,-4])for(const y of [0,1,-1,2,-2,3,-3,4,-4]){
      const p=[Math.round(b.left+b.width/2+x),Math.round(b.top+b.height/2+y)];
      if(document.elementFromPoint(...p)===el)return p;
   }
 });
 assert(start,"Output drag handle covered");
 const end=await board.locator(".react-flow__pane").evaluate(el=>{
   const b=el.getBoundingClientRect();
   const pins=[...el.querySelectorAll(".mm-pin")].map(n=>n.getBoundingClientRect());
   for(let x=64;x<b.width*.65;x+=13)for(let y=84;y<b.height-78;y+=13){
     const p=[Math.round(b.left+x),Math.round(b.top+y)];
     if(document.elementFromPoint(...p)===el&&pins.every(pin=>Math.hypot(p[0]-pin.left,p[1]-pin.top)>45))return p;
   }
 });
 assert(end);
 await page.mouse.move(...start);await page.mouse.down();await page.mouse.move(...end,{steps:14});
 assert(await board.locator(".react-flow__connection-path").count(),"Cable did not enter drag mode");
 await page.mouse.up();
 assert.equal(await cancel(),viaMenu);
 console.log("PASS same change via menu, keyboard and drag, fixed evidence read-only and cancellation");
}
