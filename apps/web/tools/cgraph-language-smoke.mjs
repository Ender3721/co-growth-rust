import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdir,mkdtemp,readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {strFromU8,strToU8,unzipSync,zipSync} from "fflate";

const root=fileURLToPath(new URL("../../../",import.meta.url));
const portable=process.env.CG_DESKTOP_CLIENT&&process.env.CG_PORTABLE_LANGUAGE==="1";
const out=join(root,".tmp",portable?"local-ui":"language");
await mkdir(out,{recursive:true});
const exe=process.env.CG_DESKTOP_CLIENT||join(root,"target","debug","co-growth-local.exe");
const browser=await chromium.launch({headless:true,...(process.platform==="win32"?{channel:"msedge"}:{})});
const line=syntax=>"Co-Growth CGraph/5-draft."+(syntax==="en"?"2":"1");
const graph=data=>strFromU8(unzipSync(data)["graph.txt"]);
const edited="Campus · 校园 🌳";
async function check(app,bytes,locale,name,run){
  const data=await mkdtemp(join(out,"sample-")),file=join(data,"garden.cgraph");
  await writeFile(file,bytes);
  const env={...process.env,CO_GROWTH_PORT:"0",CO_GROWTH_NO_OPEN:"1",CO_GROWTH_DATA:data};
  if(!process.env.CG_DESKTOP_CLIENT&&app===exe)env.CO_GROWTH_WEB=join(root,"apps/web/dist");
  else delete env.CO_GROWTH_WEB;
  const proc=spawn(app,[file],{cwd:data,env,windowsHide:true,stdio:["ignore","pipe","inherit"]});
  const page=await browser.newPage({viewport:{width:1366,height:820},locale});
  page.setDefaultTimeout(10000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route(/^https?:\/\//,route=>{
    if(new URL(route.request().url()).hostname==="127.0.0.1")return route.continue();
    errors.push("external request");
    return route.abort();
  });
  const shot=key=>page.screenshot({path:join(out,name+"-"+key+".png")});
  try{
    let target="",s="";
    for await(const chunk of proc.stdout.iterator({destroyOnReturn:false})){
      s+=chunk;target=s.match(/http:\/\/127\.0\.0\.1:\d+\/#unlock=[0-9a-f-]{72}/)?.[0];if(target)break;
    }
    assert(target);
    await page.goto(target);
    const title=page.locator('[data-id="garden"] input.node-title-input');
    await title.waitFor();
    await run({page,title,file,shot});
    assert.deepEqual(errors,[]);
  }catch(e){await shot("error");console.error(errors);throw e;}
  finally{
    await page.close();
    if(proc.exitCode===null){const done=once(proc,"exit");proc.kill();await done;}
  }
}
let legacy;
try{
  for(const syntax of ["en","zh"]){
    const other=syntax==="en"?"zh":"en",locale=syntax==="en"?"en-US":"zh-CN";
    // The VM checks an isolated package with no repository examples.
    const fixture=syntax==="en"?'Document = "test"\nTitle = "Garden"\n[Relations]\n[Details]':'文档 = "test"\n图名 = "花园"\n[关系]\n[细节]';
    const sample=portable?Buffer.from(zipSync({"graph.txt":strToU8(line(syntax)+"\n"+fixture+'\n@ garden | "Garden · 花园"\n')})):
      await readFile(join(root,"examples","rain-garden."+(syntax==="en"?"en":"zh-CN")+".cgraph"));
    await check(exe,sample,locale,syntax,async({page,title,file,shot})=>{
      const editor=page.locator(".cg-file-editor");
      const settings=editor.locator('button:has(.cg-syntax)');
      const dialog=page.locator("dialog.cg-languages"),select=dialog.locator("select");
      assert.equal(await settings.getAttribute("aria-label"),syntax==="en"?"Language settings":"语言设置");
      await title.fill(edited);await page.keyboard.press("Tab");
      await page.waitForFunction(()=>document.title.startsWith("*"));
      await settings.click();
      assert.equal(await dialog.locator("code").innerText(),line(syntax));
      await shot("preferences");
      if(portable&&syntax==="en")await page.screenshot({path:join(out,"space-language.png")});
      await select.nth(0).selectOption(other==="zh"?"zh-CN":"en");
      await select.nth(1).selectOption(syntax);
      await dialog.locator("footer button").first().click();
      assert.equal(await title.inputValue(),edited);
      assert.deepEqual(await readFile(file),sample);
      assert.equal(await settings.getAttribute("aria-label"),other==="en"?"Language settings":"语言设置");
      await page.setViewportSize({width:820,height:585});
      await shot("compact");
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
      await page.setViewportSize({width:1366,height:820});
      const [response]=await Promise.all([page.waitForResponse(r=>r.request().method()==="PUT"&&r.url().includes("/cgraph/files/")),page.keyboard.press("Control+s")]);
      assert(response.ok());
      await page.waitForFunction(()=>!document.title.startsWith("*"));
      const written=await readFile(file);
      assert.equal(graph(written).split("\n")[0],line(syntax));
      assert(graph(written).includes(edited));
      const [again]=await Promise.all([page.waitForResponse(r=>r.request().method()==="HEAD"&&r.url().includes("/cgraph/files/")),page.keyboard.press("Control+s")]);
      assert(again.ok());
      assert.deepEqual(await readFile(file),written,"repeat save must preserve the complete file revision");
      // Inspect the bytes presented to the native save dialog and simulate Cancel.
      let offered;
      await page.route("**/api/session/cgraph/files/copy",async route=>{
        offered=route.request().postDataBuffer();
        await route.fulfill({contentType:"application/json",body:"null"});
      });
      async function copy(action,expected){
        offered=null;
        const [response]=await Promise.all([page.waitForResponse(r=>r.url().endsWith("/cgraph/files/copy")),action()]);
        assert(response.ok());
        assert.equal(await response.finished(),null);
        // A response starts before the editor has consumed the cancelled Save As.
        // Only issue the next shortcut once the save controls are interactive.
        if(await editor.isVisible()){
          await dialog.waitFor({state:"detached"});
          await editor.locator(".lc-header button:enabled:has(.cg-syntax)").waitFor();
          await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
        }
        assert.equal(graph(offered).split("\n")[0],line(expected));
        return offered;
      }
      await settings.click();
      await select.nth(2).selectOption(other);
      const converted=await copy(()=>dialog.locator("footer .cg-primary").click(),other);
      assert(graph(converted).includes(edited));
      if(other==="zh")legacy=converted;
      await copy(()=>page.keyboard.press("Control+Shift+s"),syntax);
      assert.deepEqual(await readFile(file),written);
      await page.keyboard.press("Control+w");
      const space=page.locator(".cg-local-space");
      await space.locator(".cg-reopen .cg-structure .canvas-preview-title-face").first().waitFor();
      await shot("space");
      const create=()=>space.locator(".primary-button").click();
      await copy(create,syntax);
      await space.getByRole("button",{name:other==="en"?"Language settings":"语言设置",exact:true}).click();
      await select.nth(1).selectOption("auto");
      await dialog.locator("footer button").click();
      await copy(create,other);
      assert.deepEqual(await readFile(file),written);
    });
  }
  if(process.env.CG_PREVIOUS_CLIENT){
    await check(process.env.CG_PREVIOUS_CLIENT,legacy,"zh-CN","previous",async({title,file,shot})=>{
      assert.equal(await title.inputValue(),edited);
      assert.deepEqual(await readFile(file),legacy);
      await shot("reopen");
    });
    console.log("PASS previous client opened Chinese copy of an English document");
  }
  console.log("PASS language switch, unsaved edits, Ctrl+S, explicit conversion, Save As, local preview and new files");
}finally{await browser.close();}
