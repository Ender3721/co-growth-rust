// Build the web app and the native Rust debug host as for native-smoke.mjs.
// Run with node apps/web/tools/skin-phone-smoke.mjs. All data is disposable.
import assert from "node:assert/strict";
import {mkdir,mkdtemp} from "node:fs/promises";
import {join} from "node:path";
import {chromium,webkit} from "playwright";
import {root,start,stop} from "./native-test-server.mjs";

const out=join(root,".tmp","native-skin");
await mkdir(out,{recursive:true});
const center=locator=>locator.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
const tap=async locator=>{await center(locator);await locator.tap();};

function layout(section){
  const errors=[];
  const editor=section.querySelector(".skin-view");
  const rect=e=>e.getBoundingClientRect();
  const inside=(el,box)=>rect(el).left>=rect(box).left-1&&rect(el).right<=rect(box).right+1;
  const controls=section.querySelectorAll("button,input:not([type=checkbox]),select,summary,.lc-choice");
  for(const c of controls){
    if(!rect(c).width)continue;
    if(!inside(c,section)||rect(c).height<43.9||rect(c).width<43.9||c.scrollWidth>c.clientWidth+1)
      errors.push([c.outerHTML.slice(0,65),rect(c).width,rect(c).height,c.scrollWidth,c.clientWidth]);
  }
  for(const b of editor.querySelectorAll(".skin-preset")){
    const range=document.createRange();
    range.selectNodeContents(b.lastChild);
    const lines=new Set([...range.getClientRects()].map(r=>Math.round(r.top)));
    if(lines.size>(/[\u4e00-\u9fff]/.test(b.innerText)?1:3))errors.push(["wrapped "+b.innerText,rect(b).width,[...lines]]);
    for(const dot of b.querySelectorAll("i")){
      if(!inside(dot,b)||rect(dot).width<15)errors.push("swatches "+b.innerText);
    }
  }
  for(const code of editor.querySelectorAll("code")){
    if(!inside(code,code.closest("label"))||rect(code).height>28)errors.push("color "+code.innerText);
  }
  if(document.documentElement.scrollWidth>innerWidth+1||section.scrollWidth>section.clientWidth+1)errors.push("overflow");
  if(getComputedStyle(editor.querySelector(".skin-toolbar")).position==="sticky")errors.push("occluding toolbar");
  return errors;
}

// Resolve computed colors, including color-mix(), in the engine's sRGB canvas.
function contrast(section){
  const ctx=document.createElement("canvas").getContext("2d");
  function luminance(color){
    ctx.clearRect(0,0,1,1);
    ctx.fillStyle=color;
    ctx.fillRect(0,0,1,1);
    const [r,g,b]=[...ctx.getImageData(0,0,1,1).data].map(channel=>{
      const v=channel/255;
      return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;
    });
    return .2126*r+.7152*g+.0722*b;
  }
  return [...section.querySelectorAll(".skin-preset,.skin-actions button:enabled,.skin-fields label,.skin-color code,.skin-status,.skin-note,.lc-switch button")].map(el=>{
    let ancestor=el;
    while(getComputedStyle(ancestor).backgroundColor==="rgba(0, 0, 0, 0)")ancestor=ancestor.parentElement;
    const a=luminance(getComputedStyle(el).color),b=luminance(getComputedStyle(ancestor).backgroundColor);
    return [el.innerText.slice(0,15),(Math.max(a,b)+.05)/(Math.min(a,b)+.05)];
  }).filter(([,ratio])=>ratio<4.5);
}

for(const [engine,platform,executablePath] of [
  [chromium,"Android",process.env.CG_CHROMIUM_BIN],
  [webkit,"iOS",process.env.CG_WEBKIT_BIN]
]){
  const browser=await engine.launch({headless:true,executablePath});
  const server=await start(await mkdtemp(join(out,platform+"-")));
  try{
    const page=await browser.newPage({viewport:{width:393,height:852},locale:"zh-CN",hasTouch:true,
      isMobile:true,reducedMotion:"reduce",userAgent:"Mozilla/5.0 AppleWebKit/605.1.15 CoGrowthLocal/"+platform});
    page.setDefaultTimeout(7000);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route(/^https?:/,route=>{
      if(new URL(route.request().url()).origin===new URL(server.url).origin)return route.continue();
      errors.push("unexpected network");return route.abort();
    });
    const settings=page.locator(".lc-phone-tabs>button").last();
    const panel=page.locator(".lc-settings .settings-section:has(.skin-view)");
    const summary=panel.locator(".lc-subtool:has(.skin-view) > summary");
    const fontSize=panel.locator(".lc-switch").first().locator("button");
    const language=panel.locator(".lc-language select");
    const skin=panel.locator(".skin-view");
    const presets=skin.locator(".skin-preset"),actions=skin.locator(".skin-actions button");
    const [save,undo,reset]=[0,1,2].map(i=>actions.nth(i));
    const commit=async()=>{
      await tap(save);
      await skin.locator(".skin-status").filter({hasText:/皮肤已保存|Skin saved for this app only/}).waitFor();
    };
    const colors=skin.locator("input[type=color]"),font=skin.locator("select"),range=skin.locator("input[type=range]");
    const shot=async (name,focus)=>{
      await center(focus);
      await page.screenshot({path:join(out,platform+"-"+name+".png")});
    };
    const open=async()=>{
      await page.goto(server.url);
      await page.locator(".login-panel button.secondary-button").tap();
      await settings.tap();
      await tap(summary);await skin.waitFor();
      assert.equal(await presets.count(),6);
      const layout=await skin.locator(".skin-layout").boundingBox();
      assert(layout?.width>100 && layout.height>200,"the open skin controls must occupy space in the settings panel");
    };
    await open();
    await shot("393-settings",summary);
    await shot("393-presets",skin.locator(".skin-presets"));
    assert.deepEqual(await panel.evaluate(layout),[],platform+" default");
    await tap(summary);await skin.waitFor({state:"hidden"});
    await tap(summary);
    await tap(fontSize.last());
    for(const i of [1,3,4,5,0,2]){
      await tap(presets.nth(i));
      assert.equal(await presets.nth(i).getAttribute("aria-pressed"),"true");
    }
    await page.locator('html[data-skin-tone="dark"][data-workbench-type="large"]').waitFor();
    for(const locale of ["zh-CN","en"]){
      await page.setViewportSize({width:393,height:852});
      await language.selectOption(locale);
      if(await save.isDisabled()){
        await tap(presets.nth(3));await commit();await tap(presets.nth(2));
      }
      await commit();
      const status=await skin.locator(".skin-status").innerText();
      assert.match(status,locale==="en"?/saved for this app only/i:/已保存，仅在当前客户端生效/);
      assert.doesNotMatch(await skin.innerText(),/浏览器|browser/i);
      for(const width of [320,360,393,430,844]){
        await page.setViewportSize({width,height:width===844?393:852});
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
        const id=platform+" "+locale+" "+width;
        assert.deepEqual(await panel.evaluate(layout),[],id);
        assert.deepEqual(await panel.evaluate(contrast),[],id+" dark contrast");
        if([320,393,844].includes(width))await shot(locale+"-"+width+"-dark",skin.locator(".skin-presets"));
        if(locale==="en"&&[320,844].includes(width))await shot(locale+"-"+width+"-fields",skin.locator(".skin-fields"));
        await tap(presets.nth(3));await tap(undo);
        assert.equal(await presets.nth(2).getAttribute("aria-pressed"),"true");
      }
    }
    await page.setViewportSize({width:393,height:852});
    const custom=["#87b1f4","#141925","#222937"];
    for(const [i,value] of custom.entries()){
      await colors.nth(i).fill(value);
      assert.equal(await skin.locator(".skin-color code").nth(i).innerText(),value.toUpperCase());
    }
    await font.selectOption("serif");await range.fill("15");
    assert.equal(await skin.locator("output").innerText(),"15px");
    await commit();await tap(reset);await tap(undo);
    // Same-origin reload here. device-skin-smoke.mjs also restarts Rust on a new port.
    await page.goto("about:blank");await open();
    for(const [i,value] of custom.entries())assert.equal(await colors.nth(i).inputValue(),value);
    assert.equal(await font.inputValue(),"serif");assert.equal(await range.inputValue(),"15");
    assert.equal(await fontSize.last().getAttribute("aria-pressed"),"true");
    await tap(page.locator("#settings-tab-advanced"));
    const row=page.locator(".lc-module-setting").first();
    for(const width of [320,393]){
      await page.setViewportSize({width,height:852});
      await shot(width+"-modules",row);
      assert(await row.evaluate(el=>{
        const bounds=el.getBoundingClientRect();
        const description=el.firstElementChild.getBoundingClientRect();
        return description.width>=bounds.width-2&&[...el.querySelectorAll("button")].every(button=>{
          const b=button.getBoundingClientRect();
          return b.width>=44&&b.height>=44&&b.top>=description.bottom&&b.right<=bounds.right+1;
        });
      }),"module controls "+width);
    }
    await tap(page.locator(".lc-settings .settings-category-tabs button").first());
    await tap(reset);await commit();
    await page.goto("about:blank");await open();
    assert.equal(await presets.first().getAttribute("aria-pressed"),"true");
    await page.setViewportSize({width:1280,height:860});
    assert.equal(await skin.locator(".skin-toolbar").evaluate(el=>getComputedStyle(el).position),"sticky");
    assert.deepEqual(errors,[]);
    console.log(platform+" passed: 6 palettes, 2 languages, 5 widths, dark contrast, preview, storage and reset");
  }finally{
    await browser.close();await stop(server.child);
  }
}
