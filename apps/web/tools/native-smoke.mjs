// Isolated native-mode UI checks. The launcher uses an ephemeral loopback
// port, private test directory, and never loads a production account.
import assert from "node:assert/strict";
import {mkdir,mkdtemp,readFile} from "node:fs/promises";
import {join} from "node:path";
import {root,start,stop} from "./native-test-server.mjs";
import {chromium,webkit} from "playwright";

const out=join(root,".tmp","native-ui");
await mkdir(out,{recursive:true});

for(const [engine,platform,locale,width,executablePath] of [
  [chromium,"Android","zh-CN",360,process.env.CG_CHROMIUM_BIN],
  [webkit,"iOS","en-US",375,process.env.CG_WEBKIT_BIN]
]){
  const data=await mkdtemp(join(out,platform+"-"));
  const browser=await engine.launch({headless:true,executablePath});
  const context=await browser.newContext({viewport:{width,height:844},locale,hasTouch:true,
    isMobile:true,userAgent:"Mozilla/5.0 AppleWebKit/605.1.15 CoGrowthLocal/"+platform});
  const errors=[],external=[];
  const page=await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror",e=>errors.push(e.message));
  await context.route(/^https?:/,route=>{
    const url=new URL(route.request().url());
    if(url.hostname==="127.0.0.1")return route.continue();
    external.push(url.hostname);
    return route.abort();
  });

  const shot=async name=>{
    await page.screenshot({path:join(out,platform+"-"+name+".png")});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),name+" overflow");
  };
  const guest=page.locator(".login-panel button.secondary-button");
  const cards=page.locator(".lc-phone-tabs>div").last().locator("button");
  const home=page.locator(".lc-phone-tabs>button").first();
  const settings=page.locator(".lc-phone-tabs>button").last();
  const back=()=>page.evaluate(()=>window.dispatchEvent(new Event("cg-native-back",{cancelable:true})));
  const title="Offline "+platform;
  const en=locale==="en-US";
  let server;
  try{
    server=await start(data);
    await page.goto(server.url);
    await guest.waitFor();
    assert.equal(new URL(page.url()).hash,"");
    const lang=page.locator(".login-panel .lc-language select");
    assert.equal(await lang.inputValue(),"auto");
    assert.equal((await guest.innerText()).trim(),en?"Continue without signing in":"暂不登录，直接使用");
    await lang.selectOption(en?"zh-CN":"en");
    assert.equal((await guest.innerText()).trim(),en?"暂不登录，直接使用":"Continue without signing in");
    await lang.selectOption("auto");
    await shot("entry");
    await guest.tap();
    await page.locator(".product-intro").first().waitFor();
    await shot("home");
    await cards.tap();
    await page.locator(".lc-projects .primary-button").first().tap();
    const composer=page.locator("dialog.lc-compose");
    await composer.locator("input").fill(title);
    await composer.locator("textarea").fill("Saved while offline");
    await composer.locator(".lc-primary").tap();
    await page.getByText(title,{exact:true}).first().waitFor();
    await shot("saved");

    await settings.tap();
    const toolbar=page.getByRole("group",{name:en?"Canvas toolbar":"画布工作栏"}).first();
    await toolbar.locator("button").last().tap();
    await page.locator("dialog.run-review .run-transition").first().waitFor();
    await shot("review");
    await page.locator("dialog.run-review button.run-primary").tap();
    await page.locator("dialog.run-review").waitFor({state:"hidden"});
    assert.equal(await toolbar.locator("button").last().getAttribute("aria-pressed"),"true");

    await home.tap();
    await openRecent(page);
    await page.locator(".lc-welcome button").first().tap();
    const body=page.locator('.react-flow__node [contenteditable="true"]:visible,.react-flow__node textarea:visible').last();
    await body.fill("First line\nSecond line\nThird line\nFourth line\nFifth line\nSixth line");
    const before=await body.boundingBox();
    await page.setViewportSize({width,height:460});
    await page.waitForFunction(()=>Boolean(document.querySelector('.react-flow__viewport[style*="--lc-keyboard-offset"]')));
    const short=await body.boundingBox();
    assert(short.y>=0&&short.y+short.height<=461,"editor hidden by keyboard");
    await shot("keyboard");
    await page.setViewportSize({width,height:844});
    await page.waitForFunction(()=>!document.querySelector('.react-flow__viewport[style*="--lc-keyboard-offset"]'));
    const restored=await body.boundingBox();
    assert(Math.abs(before.y-restored.y)<3,"keyboard changed canvas coordinates");
    await page.evaluate(()=>window.dispatchEvent(new Event("cg-native-save")));
    await page.getByRole("button",{name:en?"More tools":"其他功能",exact:true}).tap();
    const tools=page.locator("dialog.lc-tools");
    const options=tools.locator(".lc-options");
    await options.waitFor();
    const labels=el=>[el.innerText,...Array.from(el.querySelectorAll("[aria-label],[placeholder]"),
      field=>field.getAttribute("aria-label")||field.getAttribute("placeholder"))].join("\n");
    if(en)assert.doesNotMatch(await tools.evaluate(labels),/[\u3400-\u9fff]/,"mixed tool labels");
    await shot("more-tools");
    for(const name of en?["Text to cards","Explore chat history","Documents","Write a journal","Record an experience"]:["文本分点","写日记"]){
      await options.getByRole("button",{name,exact:true}).tap();
      const form=tools.locator(".lc-subtool");
      await form.locator("textarea").waitFor();
      if(en)assert.doesNotMatch(await form.evaluate(labels),/[\u3400-\u9fff]/,name);
      if(name==="Text to cards"||name==="文本分点"){
        await form.locator("textarea").fill("1. 标题\n2. Second");
        await form.locator(".lc-primary").tap();
        assert.equal(await form.locator("li").first().innerText(),"标题","preserve source content");
        await form.getByRole("button",{name:en?"Edit source":"修改材料"}).tap();
      }
      if(name==="Explore chat history"){
        await form.locator("textarea").fill("Intro\n对话背景：标题");
        await form.locator(".lc-primary").tap();
        await form.locator("li").first().waitFor();
        assert.deepEqual(await form.locator("li").allInnerTexts(),["Context: Intro","对话背景: 标题"],"translate only the generated title");
        await form.getByRole("button",{name:"Edit source"}).tap();
      }
      await form.getByRole("button",{name:en?"All tools":"所有功能"}).tap();
    }
    await tools.locator("header .lc-icon").tap();
    await back();
    await home.waitFor();
    await page.goto("about:blank");
    await stop(server.child);

    server=await start(data);
    await page.goto(server.url);
    await guest.tap();
    await cards.tap();
    await page.getByText(title,{exact:true}).first().waitFor();
    await settings.tap();
    assert.equal(await toolbar.locator("button").last().getAttribute("aria-pressed"),"true");
    await home.tap();
    const name=en?"mentoring.zh-CN.cgraphx":"mentoring.zh-CN.cgraph";
    const sample=join(root,"examples",name);
    const original=await readFile(sample);
    const choice=page.waitForEvent("filechooser");
    await page.locator(".lc-quick-heading button").first().tap();
    await (await choice).setFiles(sample);
    await page.locator(".cg-file-editor").waitFor();
    assert.equal(await page.locator(".cg-file-name strong").innerText(),name);
    if(en){
      await page.locator(".cg-file-more").tap();
      const result=page.waitForEvent("download");
      await page.getByRole("button",{name:"Export a copy",exact:true}).tap();
      const download=await result;
      assert.equal(download.suggestedFilename(),name);
      assert((await readFile(await download.path())).equals(original),"export changed the original bytes");
    }
    await back();
    await page.locator(".cg-reopen").first().tap();
    await page.locator(".cg-file-editor").waitFor();
    assert.equal(await page.locator(".cg-file-name strong").innerText(),name);
    assert((await readFile(sample)).equals(original),"import changed the source");
    assert.deepEqual(errors,[]);
    assert.deepEqual(external,[]);
    console.log(platform,"language, guest library, UI provider, keyboard, relaunch and document checks passed");
  }catch(error){
    await shot("problem").catch(()=>{});
    console.error(platform,String(error.stack??error).replace(/unlock=[^\s]+/g,"[private]").slice(0,900));
    process.exitCode=1;
  }finally{
    await browser.close();
    await stop(server?.child);
  }
}

async function openRecent(page){
  const open=page.locator(".dashboard-recent-list .canvas-project-open").first();
  if(!await open.isVisible())await page.getByRole("button",{name:/最近编辑的画布|Recently edited canvases/i}).first().click();
  await open.click();
}
