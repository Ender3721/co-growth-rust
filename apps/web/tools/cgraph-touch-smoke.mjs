// Run after the web and co-growth-local --features native builds. Use real
// file inputs and isolated native libraries. No account or remote API is used.
import assert from "node:assert/strict";
import {mkdir,mkdtemp,readFile,readdir} from "node:fs/promises";
import {join} from "node:path";
import {strFromU8,unzipSync} from "fflate";
import {chromium,webkit} from "playwright";
import {root,start,stop} from "./native-test-server.mjs";

const out=join(root,".tmp","cgraph-touch");
await mkdir(out,{recursive:true});

async function gestures(page){
  const session=await page.context().newCDPSession(page);
  const dispatch=(type,xs,y)=>session.send("Input.dispatchTouchEvent",{
    type,touchPoints:xs.map((x,id)=>({x,y,id}))
  });
  const transform=()=>page.locator(".react-flow__viewport").evaluate(el=>{
    const m=new DOMMatrix(getComputedStyle(el).transform);
    return [m.e,m.a];
  });
  const [x,zoom]=await transform();
  await dispatch("touchStart",[100],155);
  for(let i=1;i<=6;i++)await dispatch("touchMove",[100+12*i],155);
  await dispatch("touchEnd",[],155);
  assert(Math.abs((await transform())[0]-x)>20,"one finger should pan in Pan mode");
  await dispatch("touchStart",[135,205],190);
  for(let i=1;i<=6;i++)await dispatch("touchMove",[135-i*12,205+i*12],190);
  await dispatch("touchEnd",[],190);
  assert((await transform())[1]>zoom*1.2,"two fingers should zoom");
  await session.detach();
}

for(const [engine,platform,locale,width,height,executablePath] of [
  [chromium,"Android","zh-CN",390,844,process.env.CG_CHROMIUM_BIN],
  [webkit,"iOS","en-US",320,568,process.env.CG_WEBKIT_BIN]
]){
  const data=await mkdtemp(join(out,platform+"-"));
  const browser=await engine.launch({executablePath});
  const page=await browser.newPage({viewport:{width,height},locale,hasTouch:true,isMobile:true,
    reducedMotion:"reduce",userAgent:"Mozilla/5.0 AppleWebKit/605.1.15 CoGrowthLocal/"+platform});
  const errors=[];
  page.setDefaultTimeout(8500);
  page.on("pageerror",e=>errors.push(e.message));
  await page.route(/^https?:/,route=>{
    if(new URL(route.request().url()).hostname==="127.0.0.1")return route.continue();
    errors.push("non-local request");
    return route.abort();
  });
  const shot=async key=>{
    await page.screenshot({path:join(out,platform+"-"+key+".png")});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),key+" overflow");
  };
  const pick=async (button,name)=>{
    const choice=page.waitForEvent("filechooser");
    await button.tap();
    await (await choice).setFiles(join(root,"examples",name));
    await page.locator(".cg-file-name").getByText(name,{exact:true}).waitFor();
  };
  const back=()=>page.evaluate(()=>window.dispatchEvent(new Event("cg-native-back",{cancelable:true})));
  const card=page.locator('.react-flow__node[data-id="A"]');
  const bar=page.locator(".cg-touch-bar button");
  const more=page.locator(".cg-file-more:visible");
  const save=page.locator(".lc-right>.cg-primary");
  const editor=card.locator(".node-content-editor:visible").last();
  const caretVisible=()=>page.waitForFunction(async()=>{
    // Wait for both WebKit selection updates and React Flow's resize observer.
    for(let i=0;i<3;i++)await new Promise(resolve=>requestAnimationFrame(resolve));
    const selection=window.getSelection(),active=document.activeElement;
    if(!selection?.rangeCount||!active?.contains(selection.focusNode))return false;
    const caret=selection.getRangeAt(0).getBoundingClientRect();
    const line=selection.focusNode instanceof Element?selection.focusNode:selection.focusNode?.parentElement;
    const r=caret.height?caret:line?.getBoundingClientRect();
    const view=active.closest(".react-flow")?.getBoundingClientRect();
    if((window.visualViewport?.height??innerHeight)<=220&&view?.height<95)return false;
    return r?.height>0&&view&&r.bottom<=view.bottom&&r.top>=view.top&&r.left>=view.left&&r.right<=view.right;
  });
  const shortKeyboard=async width=>{
    const zoom=()=>editor.evaluate(e=>new DOMMatrix(getComputedStyle(e.closest(".react-flow__viewport")).transform).a);
    const before=await zoom();
    await page.setViewportSize({width,height:150});
    await bar.first().waitFor({state:"hidden"});
    await caretVisible();
    assert(await editor.evaluate(e=>e===document.activeElement),"rotation lost keyboard focus");
    assert((await page.locator(".react-flow").boundingBox()).height>=95,"short keyboard needs room to type");
    assert(await save.isVisible()&&await page.locator(".lc-header .lc-left>button").first().isVisible(),"file actions hidden");
    for(const line of ["Line 4","Line 5","Last line"]){
      await page.keyboard.press("Enter");
      await caretVisible();
      await page.keyboard.type(line);
      if(engine===chromium&&line==="Line 5"){
        const ime=await page.context().newCDPSession(page);
        await ime.send("Input.imeSetComposition",{text:"shuru",selectionStart:5,selectionEnd:5});
        await ime.send("Input.insertText",{text:"中文输入"});
        await ime.detach();
      }
      await caretVisible();
    }
    await shot("short-keyboard");
    assert(Math.abs(await zoom()-before)<.01,"rotation shrank the active editor");
    await page.setViewportSize({width,height:360});
    await bar.first().waitFor();
    await caretVisible();
    await page.waitForFunction(()=>{
      const e=document.activeElement.closest(".react-flow__node"),r=e?.getBoundingClientRect();
      const v=e?.closest(".react-flow").getBoundingClientRect();
      return r&&v&&Math.abs((r.top+r.bottom-v.top-v.bottom)/2)<4;
    });
    assert(await editor.evaluate(e=>e===document.activeElement),"closing keyboard lost focus");
    assert.equal(await page.locator(".react-flow__viewport[style*='--lc-keyboard-offset']").count(),0);
    await page.locator(".contextual-toolbar-toggle svg:visible").first().waitFor();
    await shot("keyboard-closed");
  };
  const fit=async()=>{
    await page.waitForFunction(()=>{
      const nodes=[...document.querySelectorAll(".react-flow__node")];
      const box=document.querySelector(".react-flow")?.getBoundingClientRect();
      return box&&nodes.length===2&&nodes.every(node=>{
        const r=node.getBoundingClientRect();
        return r.width>65&&r.left>=box.left&&r.top>=box.top&&r.right<=box.right&&r.bottom<=box.bottom
          &&document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest(".react-flow__node")===node;
      });
    });
  };
  let server;
  try{
    server=await start(data);
    await page.goto(server.url);
    await page.locator(".login-panel button.secondary-button").tap();
    const name="mentoring.zh-CN.cgraph";
    const source=join(root,"examples",name),original=await readFile(source);
    await pick(page.locator(".lc-quick-heading button").first(),name);
    await fit();
    await page.waitForFunction(()=>{
      const titles=[...document.querySelectorAll(".canvas-overview-title")];
      return titles.length===2&&titles.every(t=>parseFloat(getComputedStyle(t.firstElementChild).fontSize)>=40);
    });
    assert.equal(await bar.count(),6);
    assert.equal(await page.locator(".canvas-left-dock:visible,.canvas-right-dock:visible").count(),0);
    await shot("first");
    await bar.nth(4).tap();
    const overlay=page.locator(".canvas-view-buttons button:has(.lucide-type)");
    await overlay.tap();
    await page.locator(".canvas-overlay-settings input[role=switch]").uncheck();
    await page.locator(".canvas-overview-title").first().waitFor({state:"hidden"});
    await page.locator(".canvas-minimap-toggle").tap();
    await page.locator(".react-flow__minimap").waitFor();
    await back();
    await page.locator(".canvas-right-dock").waitFor({state:"hidden"});
    await bar.nth(2).tap();
    await page.locator(".object-tool-grid button").first().tap();
    await shot("draw");
    await back();
    await bar.nth(1).tap();
    if(engine===chromium){
      await bar.nth(1).tap();
      await gestures(page);
      await bar.nth(1).tap();
      await bar.last().tap();
      await fit();
    }
    await bar.nth(3).tap();
    await page.locator(".canvas-toolbar-search input").fill("学生");
    await page.locator(".canvas-search-results button").first().tap();
    await page.locator('.react-flow__node.selected[data-id="B"]').waitFor();
    await bar.last().tap();
    await fit();
    await card.tap();
    const actions=page.locator(".canvas-card-action");
    await actions.first().tap();
    const reader=page.locator("dialog[data-touch-reader]");
    const nav=reader.locator(".card-reader-toolbar>button").nth(1);
    assert((await reader.locator(".canvas-reading-body").boundingBox()).width>=width-4);
    await shot("reader");
    await nav.tap();
    await reader.locator(".reader-title-select").last().tap();
    await reader.locator(".canvas-reading-body [data-reader-node=B]").waitFor();
    await nav.tap();
    await back();
    await reader.locator(".canvas-reading-body").waitFor();
    await back();
    await reader.waitFor({state:"hidden"});
    await bar.last().tap();
    await fit();
    await card.tap();
    await actions.last().tap();
    await editor.waitFor();
    assert(await editor.evaluate(e=>e===document.activeElement),"editor focus");
    const marker="Local change "+platform;
    await editor.fill("首行");
    for(const line of ["Second line",marker]){
      await page.keyboard.press("Enter");
      await page.keyboard.type(line);
    }
    await page.setViewportSize({width,height:height-300});
    await caretVisible();
    assert(await bar.first().isVisible(),"portrait controls should stay available");
    await shot("keyboard");
    assert(await editor.evaluate(e=>e===document.activeElement),"keyboard resize lost focus");
    await shortKeyboard(750);
    await page.setViewportSize({width,height});
    await save.tap();
    await save.locator(".lucide-check").waitFor();
    const copies=(await readdir(data,{recursive:true})).filter(path=>path.endsWith(".cgraph"));
    assert.equal(copies.length,1,"one private native copy");
    const bytes=await readFile(join(data,copies[0]));
    const stored=strFromU8(unzipSync(bytes)["graph.txt"]);
    assert(stored.includes(marker),"stored edit");
    assert(stored.includes("Last line"),"stored edits after rotation");
    if(engine===chromium)assert(stored.includes("中文输入")&&!stored.includes("shuru"),"stored IME commit");
    assert((await readFile(source)).equals(original),"modified source file");
    await back();
    await page.locator(".cg-reopen").first().tap();
    await fit();
    await card.tap();
    await actions.first().tap();
    await reader.getByText(marker,{exact:false}).first().waitFor();
    await reader.getByText("Last line",{exact:true}).first().waitFor();
    await back();
    await page.setViewportSize({width:430,height:880});
    await bar.last().tap();
    await fit();
    await bar.nth(4).tap();
    if(!await page.locator(".canvas-overlay-settings input").first().isVisible())await overlay.tap();
    await page.locator(".canvas-overlay-settings input[role=switch]").check();
    await back();
    await more.tap();
    await pick(page.locator(".cg-file-actions button:has(.lucide-folder-open)"),"signal-flow.en.cgraphx");
    await page.locator(".cg-file-tabs:visible button").nth(1).waitFor();
    await more.tap();
    await page.locator(".cg-view-switch:visible button").last().tap();
    await page.locator('.cg-file-editor[data-flow-view="live"]:visible').waitFor();
    await page.locator(".cg-structure-tools .cg-run:visible").first().tap();
    const player=page.locator(".cg-player:visible");
    await player.locator(".cg-trace").waitFor();
    await shot("live");
    await player.locator(".cg-stop").tap();
    await back();
    await page.locator(".cg-file-name").getByText(name,{exact:true}).waitFor();
    await page.emulateMedia({reducedMotion:"no-preference"});
    await fit();
    await card.tap();
    await actions.first().waitFor();
    await page.setViewportSize({width:780,height:360});
    await fit();
    assert(await card.evaluate(e=>e.classList.contains("selected")),"rotation cleared the selected card");
    await actions.first().tap();
    await reader.locator(".card-reader-toolbar>button").first().tap();
    // The reader animates the canvas back to the selected card.
    await page.waitForFunction(async()=>{
      const v=document.querySelector(".react-flow__viewport");
      const before=v.style.transform;
      await new Promise(resolve=>setTimeout(resolve,100));
      return v.style.transform===before;
    });
    await actions.last().tap();
    await editor.waitFor();
    // Opening a keyboard in landscape changes just height. Save directly
    // from the short view and confirm we didn't replace the user's viewport.
    const position=()=>page.locator(".react-flow__viewport").evaluate(async e=>{
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
      return getComputedStyle(e).transform;
    });
    const initial=await position();
    await page.setViewportSize({width:780,height:150});
    await bar.first().waitFor({state:"hidden"});
    await page.keyboard.type("Landscape ");
    await caretVisible();
    await page.setViewportSize({width:780,height:360});
    await bar.first().waitFor();
    assert.equal(await position(),initial,"keyboard resize changed the viewport");
    await page.setViewportSize({width:780,height:150});
    await bar.first().waitFor({state:"hidden"});
    await save.tap();
    await save.locator(".lucide-check").waitFor();
    await page.setViewportSize({width:780,height:360});
    await bar.first().waitFor();
    await bar.first().tap();
    await page.waitForFunction(()=>{
      const node=document.activeElement?.closest(".react-flow__node");
      if(!node||["A","B"].includes(node.dataset.id))return false;
      const box=node.closest(".react-flow").getBoundingClientRect(),r=node.getBoundingClientRect();
      return r.left>=box.left&&r.top>=box.top&&r.right<=box.right&&r.bottom<=box.bottom;
    });
    await shot("landscape");
    assert.deepEqual(errors,[]);
    console.log(platform,"touch tools, reader, short keyboard, multiline save, live graph and rotation passed");
  }catch(error){
    await shot("problem").catch(()=>{});
    console.error(platform,String(error.stack??error).replace(/unlock=[^\s]+/g,"[private]").slice(0,900));
    process.exitCode=1;
  }finally{
    await browser.close();
    await stop(server?.child);
  }
}
