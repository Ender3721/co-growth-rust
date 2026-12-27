import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdir,mkdtemp,readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";

const root=fileURLToPath(new URL("../../../",import.meta.url));
const out=join(root,".tmp","graph-export");
await mkdir(out,{recursive:true});
const exe=process.env.CG_DESKTOP_CLIENT||join(root,"target","debug","co-growth-local.exe");
const browser=await chromium.launch({headless:true,...(process.platform==="win32"?{channel:"msedge"}:{})});
const formats=["canvas","graphml","dot","drawio","csv"];
async function run(language) {
  const data=await mkdtemp(join(out,"sandbox-")),file=join(data,"garden.cgraph");
  const complex=language==="complex";
  const sample=await readFile(complex?process.env.CG_EXPORT_COMPLEX:join(root,"examples","rain-garden."+language+".cgraph"));
  await writeFile(file,sample);
  const env={...process.env,CO_GROWTH_PORT:"0",CO_GROWTH_NO_OPEN:"1",CO_GROWTH_DATA:data};
  if(!process.env.CG_DESKTOP_CLIENT)env.CO_GROWTH_WEB=join(root,"apps/web/dist");
  else delete env.CO_GROWTH_WEB;
  const proc=spawn(exe,[file],{cwd:data,env,windowsHide:true,stdio:["ignore","pipe","inherit"]});
  const page=await browser.newPage({viewport:{width:1366,height:840},locale:complex?"zh-CN":language});
  page.setDefaultTimeout(12000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.route(/^https?:\/\//,route=>{
    if(new URL(route.request().url()).hostname==="127.0.0.1")return route.continue();
    errors.push("external request");return route.abort();
  });
  const shot=name=>page.screenshot({path:join(out,language+"-"+name+".png")});
  try{
    let target="",s="";
    for await(const chunk of proc.stdout.iterator({destroyOnReturn:false})){
      s+=chunk;target=s.match(/http:\/\/127\.0\.0\.1:\d+\/#unlock=[0-9a-f-]{72}/)?.[0];if(target)break;
    }
    assert(target);
    await page.goto(target);
    const title=page.locator(complex?'[data-id="graph"] input.node-title-input':'[data-id="garden"] input.node-title-input');
    await title.waitFor();
    const open=page.locator(".graph-export-trigger"),dialog=page.locator("dialog.cge-dialog[open]");
    const button=id=>dialog.locator('[data-format="'+id+'"]');
    const save=dialog.locator(".cge-save");
    const download=async name=>{
      const [file]=await Promise.all([page.waitForEvent("download"),save.click()]);
      assert.equal(file.suggestedFilename(),name);
      const path=join(out,language+"-"+name);
      await file.saveAs(path);await dialog.waitFor({state:"hidden"});
      return readFile(path,"utf8");
    };
    if(complex){
      for(const format of formats) {
        await open.click();await button(format).click();
        await dialog.locator(".cge-filename input").fill("Boundary");
        if(format==="drawio")await shot("preview");
        const source=await download("Boundary."+format);
        assert.doesNotMatch(source,/m001\.png|data:image|eaa7a3f1/);
        if(format==="canvas"){
          const {nodes,edges}=JSON.parse(source);
          assert.equal(nodes.length,8);
          assert.equal(nodes.filter(n=>n.type==="group").length,3);
          assert.equal(edges.length,9);
          assert.equal(edges.filter(e=>e.fromNode===e.toNode).length,2);
        }
        if(format==="graphml"){
          assert.equal((source.match(/<node id/g)??[]).length,5);
          assert.equal((source.match(/<edge id/g)??[]).length,9);
        }
      }
      assert.deepEqual(await readFile(file),sample);assert.deepEqual(errors,[]);
      console.log("PASS complex CGraph including same-name nodes, self-loops, parallel links and nested frames");
      return;
    }
    await open.click();await button("canvas").waitFor();
    assert.equal(await dialog.locator("h2").innerText(),language==="en"?"Export canvas":"导出画布");
    assert.equal(await dialog.locator("[data-format]").count(),6);
    assert.equal(await dialog.locator(".cge-map g").count(),4);
    await shot("preview");
    await page.keyboard.press("Escape");
    await dialog.waitFor({state:"hidden"});
    for(const format of formats){
      await open.click();
      await button(format).click();
      if(format==="graphml") {
        assert.equal(await dialog.locator(".cge-extra input").count(),1);
        await dialog.locator(".cge-extra input").check();
        await shot("mixed");
        await dialog.locator(".cge-extra input").uncheck();
      }
      if(format==="csv") {
        assert.equal(await dialog.locator("tbody tr").count(),6);
        await shot("table");
      }
      await dialog.locator(".cge-filename input").fill("Garden");
      await dialog.locator(".cge-preview-head button").click();
      const fragment=await dialog.locator("pre").textContent();
      if(format==="drawio")await shot("source");
      const source=await download("Garden."+format);
      assert(source.startsWith(fragment.slice(0,100)));
      assert.match(source,/Rain garden|雨水花园/);
      assert.doesNotMatch(source,/flow\.txt|data:text|file-flow|c9b94da9/);
      if(format==="graphml")assert.match(source,/key="kind">overflow</);
    }
    const edited="Edited · 改动 🌿";
    await title.fill(edited);
    await open.click();await button("canvas").waitFor();
    await dialog.locator(".cge-filename input").fill("Edited");
    await dialog.locator(".cge-options input").uncheck();
    assert(await button("json").isDisabled());
    await page.keyboard.press("Control+s");
    await page.setViewportSize({width:820,height:585});
    await shot("compact");
    assert(await dialog.evaluate(el=>el.scrollWidth<=el.clientWidth&&el.getBoundingClientRect().bottom<=innerHeight));
    const compact=JSON.parse(await download("Edited.canvas"));
    assert(compact.nodes.some(n=>n.text===edited));
    assert.equal(compact.nodes.length,5);assert.equal(compact.edges.length,3);
    assert.equal(compact.edges.filter(e=>e.toEnd==="none").length,1);
    assert.deepEqual(await readFile(file),sample);
    assert.equal(await title.inputValue(),edited);
    assert.deepEqual(errors,[]);
    console.log("PASS", language, "offline CGraph, all 5 downloads, unsaved edits, no file changes");
  } catch(e) {await shot("error");console.error(errors);throw e;}
  finally{
    await page.close();
    if(proc.exitCode===null){const done=once(proc,"exit");proc.kill();await done;}
  }
}
try{
  for(const lang of ["zh-CN","en"])await run(lang);
  if(process.env.CG_EXPORT_COMPLEX)await run("complex");
}finally{await browser.close();}
