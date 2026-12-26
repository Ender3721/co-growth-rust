import assert from "node:assert/strict";

// Black-box checks against the DOM and SVG geometry. No image comparison.
export async function checkMap(page,objects){
 const root=page.locator(".mm-root"),board=root.locator(".mm-board");
 const node=id=>board.locator('[data-module="'+id+'"]');
 const frame=board.locator('[data-group="信息对象"]');
 const btn=title=>root.locator('[title="'+title+'"]');
 const settle=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>requestAnimationFrame(()=>done())))));
 const read=async()=>{await settle();return Promise.all(objects.map(id=>node(id).boundingBox()));};
 const drag=async(locator,dx,dy,cancel=false)=>{
   const a=await locator.boundingBox();
   assert(a?.width&&a?.height);
   const x=a.x+a.width/2,y=a.y+a.height/2;
   await page.mouse.move(x,y);await page.mouse.down();
   await page.mouse.move(x+dx,y+dy,{steps:8});
   if(cancel)await page.keyboard.press("Escape");
   await page.mouse.up();await settle();
 };
 const all=root.locator(".mm-levels button").first();
 await all.click();await settle();
 const total=await board.locator(".mm-tile").count();
 assert(total>15);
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
 const before=await read();
 assert(before.every(b=>Math.abs(b.y-before[0].y)<1));
 const paths=()=>board.locator(".react-flow__edge-path").evaluateAll(lines=>lines.map(p=>p.getAttribute("d")));
 const initial=await paths();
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
 assert.equal(await board.locator(".cg-envelope").count(),1);
 await btn("重置排版").click();await all.click();await settle();
 await root.getByRole("button",{name:"全部依赖",exact:true}).click();await settle();
 const edges=await paths();assert(edges.length>=initial.length);
 assert(edges.every(d=>d&&!d.includes("NaN")));
 await root.getByRole("button",{name:"全部依赖",exact:true}).click();
 console.log("PASS layers, objects, live ports, move, resize, Escape, undo, redo, fold and group",total,edges.length);
}
