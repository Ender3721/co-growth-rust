// Exercise the Mac menu contract against native-mode Rust and the real editor.
// The app bundle and Finder are checked separately by smoke-macos.sh.
import assert from "node:assert/strict";
import {mkdir,mkdtemp,readFile,readdir} from "node:fs/promises";
import {join} from "node:path";
import {strFromU8,unzipSync} from "fflate";
import {chromium,webkit} from "playwright";
import {root,start,stop} from "./native-test-server.mjs";

const out=join(root,".tmp","mac-commands");
await mkdir(out,{recursive:true});
for(const [engine,locale,executablePath] of [
  [webkit,"zh-CN",process.env.CG_WEBKIT_BIN],
  [chromium,"en-US",process.env.CG_CHROMIUM_BIN]
]){
  const data=await mkdtemp(join(out,locale+"-"));
  const browser=await engine.launch({executablePath});
  const page=await browser.newPage({viewport:{width:1150,height:800},locale,
    userAgent:"Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 CoGrowthLocal/macOS"});
  const errors=[];
  page.setDefaultTimeout(9000);
  page.on("pageerror",error=>errors.push(error.message));
  const shot=key=>page.screenshot({path:join(out,locale+"-"+key+".png")});
  const command=action=>page.evaluate(key=>window.__coGrowthMacCommand(key),action);
  const editor=page.locator(".cg-file-editor:visible");
  const prompt=page.locator("dialog.cg-file-prompt[open]");
  const sample=join(root,"examples","mentoring.zh-CN.cgraph");
  const original=await readFile(sample);
  const localCopies=async()=>Promise.all((await readdir(data,{recursive:true}))
    .filter(name=>name.endsWith(".cgraph")).map(async path=>readFile(join(data,path))));
  const text=buffer=>strFromU8(unzipSync(buffer)["graph.txt"]);
  const open=async button=>{
    const chooser=page.waitForEvent("filechooser");
    await button.click();
    await (await chooser).setFiles(sample);
  };
  const edit=async value=>{
    const card=editor.locator('.react-flow__node[data-id="A"]');
    await card.locator(".card-inspect").click();
    const reader=page.locator("dialog.canvas-reading-dialog[open]");
    await reader.locator(".canvas-reading-content").click();
    await reader.locator('.canvas-reading-editor [contenteditable="true"]:visible').last().fill(value);
    await reader.locator(".card-reader-toolbar>button").first().click();
    await page.waitForFunction(()=>document.title.startsWith("* "));
  };
  let failWrite=false,server;
  try{
    server=await start(data);
    const origin=new URL(server.url).origin;
    await page.route(/^https?:/,route=>{
      const request=route.request(),url=new URL(request.url());
      if(url.origin!==origin){errors.push("Unexpected external request");return route.abort();}
      if(failWrite&&request.method()==="PUT"&&url.pathname.startsWith("/api/session/cgraph/files/")){
        return route.fulfill({status:409,json:{error:"Simulated incoming revision"}});
      }
      return route.continue();
    });
    await page.goto(server.url);
    await page.locator(".login-panel").waitFor();
    assert(await command("canOpen"));
    await open(page.locator(".login-panel button.lc-plain").filter({hasText:".cgraph"}));
    await editor.waitFor();
    await editor.locator('.react-flow__node[data-id="A"] .card-inspect').click();
    await page.locator("dialog.canvas-reading-dialog[open]").waitFor();
    assert(await command("save"));
    assert(await command("close"));
    await page.locator("dialog.canvas-reading-dialog[open]").waitFor({state:"hidden"});
    await edit("First independent edit");
    await open(editor.locator(".lc-left button:has(.lucide-folder-open)"));
    await editor.locator(".cg-file-tabs button").nth(1).waitFor();
    assert.equal((await localCopies()).length,2,"same name should get separate local copies");
    const labels=await editor.locator(".cg-file-tabs button").allTextContents();
    assert.notEqual(labels[0],labels[1],"same-name tabs should be distinguishable");
    await edit("Second independent edit");
    const selected=editor.locator(".cg-file-tabs button[aria-selected=true]");
    const tab=()=>selected.evaluate(el=>Array.from(el.parentElement.children).indexOf(el));
    assert.equal(await tab(),1);
    assert(await command("previous"));
    assert.equal(await tab(),0);
    assert(await command("next"));
    assert.equal(await tab(),1);
    await shot("tabs");

    // Cancel must leave both dirty tabs editable, including the hidden tab.
    let closing=command("closeWindow");
    await prompt.waitFor();
    assert((await prompt.innerText()).includes("2 · mentoring.zh-CN.cgraph"),"confirm the selected copy");
    assert.equal(await command("canOpen"),false);
    assert.equal(await command("new"),false);
    await shot("protect");
    await prompt.locator("footer button").first().click();
    assert.equal(await closing,false);
    await prompt.waitFor({state:"hidden"});
    assert.equal(await editor.locator(".cg-file-tabs button i").count(),2);
    failWrite=true;
    closing=command("closeWindow");
    await prompt.locator("footer .cg-primary").click();
    assert.equal(await closing,false);
    await prompt.waitFor({state:"hidden"});
    assert.equal(await editor.locator(".cg-file-tabs button i").count(),2);
    assert((await localCopies()).every(copy=>copy.equals(original)));
    failWrite=false;
    assert(await command("save"));
    const download=page.waitForEvent("download");
    assert(await command("export"));
    assert(text(await readFile(await (await download).path())).includes("Second independent edit"));
    closing=command("closeWindow");
    await prompt.locator("footer .cg-primary").click();
    assert(await closing);
    await editor.waitFor({state:"hidden"});
    const copies=(await localCopies()).map(text);
    assert(copies.some(t=>t.includes("First independent edit")));
    assert(copies.some(t=>t.includes("Second independent edit")));
    assert((await readFile(sample)).equals(original));

    assert(await command("newExtended"));
    await editor.locator(".cg-file-name strong").filter({hasText:/\.cgraphx$/}).waitFor();
    assert(await command("duplicate"));
    assert(await command("new"));
    await editor.locator(".cg-file-name strong").filter({hasText:/\.cgraph$/}).waitFor();
    assert(await command("close"));
    await editor.locator(".cg-file-name strong").filter({hasText:/\.cgraphx$/}).waitFor();
    assert(await command("closeWindow"));
    await editor.waitFor({state:"hidden"});
    assert(await command("closeWindow"));
    assert.deepEqual(errors,[]);
    console.log(locale,"isolated saves, same-name tabs, save failure, cancel, export, new and duplicate passed");
  }catch(error){
    await shot("problem").catch(()=>{});
    console.error(locale,errors.slice(0,3),String(error.stack??error).replace(/unlock=[^\s]+/g,"[private]").slice(0,900));
    process.exitCode=1;
  }finally{
    await browser.close();
    await stop(server?.child);
  }
}
