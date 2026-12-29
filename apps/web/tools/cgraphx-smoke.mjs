import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {once} from "node:events";
import {mkdir,mkdtemp,readFile,stat,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {chromium} from "playwright";
import {strFromU8,strToU8,zipSync,unzipSync} from "fflate";
import {exerciseLiveGraph} from "./cgraph-live-smoke.mjs";

const root=fileURLToPath(new URL("../../../",import.meta.url));
const out=join(root,".tmp","local-ui");
await mkdir(out,{recursive:true});
const exe=process.env.CG_DESKTOP_CLIENT||join(root,"target","debug","co-growth-local.exe");
const raw=bytes=>strFromU8(unzipSync(bytes)["graph.txt"]);
const browser=await chromium.launch({headless:true,...(process.platform==="win32"?{channel:"msedge"}:{})});
const body='Co-Growth CGraphX/1-draft.1\n文档 = "ab"\n图名 = "导师与学生"\n[关系]\n[细节]\n@ A | "A · 导师"\n  正文 = "提供研究指导和项目经费。"\n@ B | "B · 学生"\n  正文 = "做实验，记录结果和疑问。"\n';
const layout={version:1,nodes:{A:{pos:[-430,-110],size:[270,220]},B:{pos:[160,-110],size:[270,220]}}};
const input=zipSync({"graph.txt":strToU8(body),"layout.json":strToU8(JSON.stringify(layout))});
async function exercise(bytes,ext,run,app=exe,locale="zh-CN",touch=false){
  const data=await mkdtemp(join(out,"cx-")),file=join(data,"AB."+ext);
  await writeFile(file,bytes);
  const env={...process.env,CO_GROWTH_PORT:"0",CO_GROWTH_NO_OPEN:"1",CO_GROWTH_DATA:data};
  if(!process.env.CG_DESKTOP_CLIENT&&app===exe)env.CO_GROWTH_WEB=join(root,"apps/web/dist");
  else delete env.CO_GROWTH_WEB;
  const child=spawn(app,[file],{env,cwd:data,windowsHide:true,stdio:["ignore","pipe","inherit"]});
  const page=await browser.newPage({viewport:touch?{width:390,height:844}:{width:1366,height:820},hasTouch:touch,locale});
  const errors=[],runs=[];
  page.on("request",r=>{if(r.url().includes("/api/session/cgraph/run/"))runs.push(r.postDataJSON());});
  page.setDefaultTimeout(9000);
  page.on("pageerror",error=>errors.push(error.message));
  await page.route(/^https?:\/\//,route=>{
    if(new URL(route.request().url()).hostname==="127.0.0.1")return route.continue();
    errors.push("external request");return route.abort();
  });
  const shot=key=>page.screenshot({path:join(out,"cgraphx-"+key+".png")});
  try{
    let output="",url;
    for await(const chunk of child.stdout.iterator({destroyOnReturn:false})){
      output+=chunk;
      url=output.match(/http:\/\/127\.0\.0\.1:\d+\/#unlock=[0-9a-f-]{72}/)?.[0];
      if(url)break;
    }
    assert(url);
    await page.goto(url);
    await page.locator(".cg-file-editor .react-flow__node input.node-title-input").first().waitFor();
    await page.waitForFunction(()=>document.fonts.status==="loaded");
    const labels=page.locator(".cg-file-editor .graph-relation-label");
    const modal=page.locator("dialog.graph-relation-dialog");
    const save=async()=>{
      const response=page.waitForResponse(r=>r.request().method()==="PUT"&&r.url().includes("/cgraph/files/"));
      await page.keyboard.press("Control+s");
      const result=await response;
      assert(result.ok());
      assert.equal(result.request().headers()["x-cgraph-format"],ext);
      await page.waitForFunction(()=>!document.title.startsWith("*"));
      return readFile(file);
    };
    const saveUnchanged=async()=>{
      const before=await readFile(file),time=(await stat(file,{bigint:true})).mtimeNs;
      assert(!(await page.title()).startsWith("*"));
      const [result]=await Promise.all([
        page.waitForResponse(r=>["HEAD","PUT"].includes(r.request().method())&&r.url().includes("/cgraph/files/")),
        page.keyboard.press("Control+s")
      ]);
      assert.equal(result.request().method(),"HEAD");
      assert(result.ok()&&result.headers()["x-cgraph-revision"]);
      assert.equal((await stat(file,{bigint:true})).mtimeNs,time);
      const stored=await readFile(file);
      assert.deepEqual(stored,before);
      return stored;
    };
    const copy=async(format,syntax)=>{
      let offered;
      const endpoint="**/api/session/cgraph/files/copy";
      await page.route(endpoint,async route=>{
        offered={bytes:route.request().postDataBuffer(),format:route.request().headers()["x-cgraph-format"]};
        await route.fulfill({json:null});
      });
      await page.getByRole("button",{name:"另存为",exact:true}).click();
      const dialog=page.getByRole("dialog",{name:"另存为",exact:true});
      assert.deepEqual(await dialog.getByLabel("副本格式").locator("option").allTextContents(),[".cgraphx",".cgraph"]);
      await dialog.getByLabel("副本格式").selectOption(format);
      await dialog.getByLabel("副本语法").selectOption(syntax);
      await shot("copy-"+format);
      await Promise.all([page.waitForResponse(r=>r.url().endsWith("/cgraph/files/copy")),dialog.locator("footer .cg-primary").click()]);
      await page.unroute(endpoint);
      assert.equal(offered.format,format);
      assert.match(raw(offered.bytes),new RegExp("^Co-Growth "+(format==="cgraph"?"CGraph/5":"CGraphX/1")+"-draft\\."+(syntax==="en"?2:1)));
      return offered.bytes;
    };
    const result=await run({page,shot,file,labels,modal,save,saveUnchanged,copy,runs});
    assert.deepEqual(errors,[]);
    return result;
  }catch(error){
    console.log({errors,ext,alerts:await page.locator("[role=alert]").allTextContents()});
    await shot("error");throw error;
  }finally{
    await page.close();
    if(child.exitCode===null){const done=once(child,"exit");child.kill();await done;}
  }
}

try{
  await exerciseLiveGraph({exercise,input,raw});
  const saved=await exercise(input,"cgraphx",async({page,shot,labels,modal,save})=>{
    const handle=(id,side)=>page.locator('.react-flow__node[data-id="'+id+'"] .react-flow__handle-'+side).first();
    async function connect(from,to,name,description){
      await page.locator('.react-flow__node[data-id="'+from+'"]').hover();
      const a=await handle(from,"right").boundingBox(),b=await handle(to,"left").boundingBox();
      assert(a&&b);
      await page.mouse.move(a.x+a.width/2,a.y+a.height/2);
      await page.mouse.down();
      await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:25});
      await page.mouse.up();
      await modal.waitFor();
      assert.match(await modal.locator(".graph-relation-ends").innerText(),new RegExp("^"+from));
      if(!name){
        await page.keyboard.press("Escape");
        await modal.waitFor({state:"hidden"});
        return;
      }
      await modal.getByLabel("关系名称").fill(name);
      await modal.getByLabel("关系说明").fill(description);
      if(name==="反馈")await shot("edit");
      await modal.getByRole("button",{name:"完成"}).click();
      await modal.waitFor({state:"detached"});
    }
    await connect("A","B");
    assert.equal(await labels.count(),0);
    await connect("A","B","指导","每周讨论实验。");
    await connect("A","B","资助","支付材料费。");
    await connect("B","A","反馈","提交实验结果。\n附上疑问。");
    await labels.nth(2).waitFor();
    assert.equal(await labels.count(),3);
    await page.keyboard.press("Control+z");
    await labels.filter({hasText:"反馈"}).waitFor({state:"hidden"});
    assert.equal(await labels.count(),2);
    await page.keyboard.press("Control+Shift+z");
    await labels.filter({hasText:"反馈"}).waitFor();
    const paths=await page.locator(".cg-file-editor path[data-cut-edge]").evaluateAll(list=>list.map(n=>n.getAttribute("d")));
    assert.equal(new Set(paths).size,3);
    const positions=await labels.evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().y).sort((a,b)=>a-b));
    assert(positions[1]-positions[0]>18&&positions[2]-positions[1]>18);
    await shot("relations");
    const cut=page.locator(".cg-file-editor path[data-cut-edge]").nth(1);
    const point=await cut.evaluate(path=>{
      const p=path.getPointAtLength(path.getTotalLength()*.3).matrixTransform(path.getScreenCTM());
      return {x:p.x,y:p.y};
    });
    await page.mouse.click(point.x,point.y);
    await labels.filter({hasText:"资助"}).waitFor({state:"hidden"});
    assert.deepEqual(await labels.allTextContents(),["指导","反馈"]);
    await page.keyboard.press("Control+z");
    await labels.filter({hasText:"资助"}).waitFor();
    await labels.filter({hasText:"指导"}).click();
    assert.equal(await modal.getByLabel("关系说明").inputValue(),"每周讨论实验。");
    await modal.getByLabel("关系说明").fill("不要保存这条草稿");
    await page.keyboard.press("Escape");
    await modal.waitFor({state:"hidden"});
    await labels.filter({hasText:"资助"}).press("Enter");
    await modal.getByLabel("关系说明").fill("报销两次材料费。");
    const data=await save();
    const txt=raw(data);
    assert.equal(txt.match(/\| A → B \|/g)?.length,2);
    assert.equal(txt.match(/\| B → A \|/g)?.length,1);
    for(const s of ["每周讨论实验。","报销两次材料费。","提交实验结果。\\n附上疑问。"])assert(txt.includes(s),s);
    assert(!txt.includes("不要保存"));
    return data;
  });
  const legacy=await exercise(saved,"cgraphx",async({page,labels,modal,copy,file,shot})=>{
    await labels.nth(2).waitFor();
    await labels.filter({hasText:"反馈"}).click();
    assert.equal(await modal.getByLabel("关系说明").inputValue(),"提交实验结果。\n附上疑问。");
    await modal.getByRole("button",{name:"取消"}).click();
    await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
      writeText:async value=>{window.testCopiedRelations=value;}
    }}));
    await page.getByRole("button",{name:"画布结构",exact:true}).click();
    const outline=page.locator("dialog.canvas-outline");
    await outline.locator("summary").first().click();
    assert.match(await outline.locator("footer").innerText(),/本地文件不会自动入库/);
    assert.equal(await outline.locator(".outline-relations li").count(),3);
    await outline.getByRole("button",{name:"复制关系描述"}).click();
    const description=await page.evaluate(()=>window.testCopiedRelations);
    assert.match(description,/A · 导师 「指导」→ B · 学生\n  每周讨论实验。/);
    assert.match(description,/B · 学生 「反馈」→ A · 导师\n  提交实验结果。\n  附上疑问。/);
    await shot("outline");
    await page.keyboard.press("Escape");
    await outline.waitFor({state:"hidden"});
    const bytes=await copy("cgraph","zh");
    assert.deepEqual(await readFile(file),saved);
    assert.equal(raw(bytes).match(/^& /gm)?.length,3);
    await page.getByRole("button",{name:"复制或同步",exact:true}).click();
    await page.getByRole("button",{name:"复制到空间",exact:true}).click();
    await page.getByRole("status").filter({hasText:"已复制到"}).waitFor();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Control+w");
    await page.locator(".cg-reopen .cg-structure-links path").first().waitFor();
    for(const ext of ["cgraphx","cgraph"]){
      const create=page.getByRole("button",{name:"新建 ."+ext,exact:true});
      assert.equal(await create.getAttribute("title"),null);
    }
    await shot("recent");
    await page.getByLabel("切换工作空间").selectOption("personal");
    await page.locator(".canvas-project-card",{hasText:"导师与学生"}).locator(".canvas-project-open").click();
    const copied=page.locator(".graph-relation-label");
    await copied.nth(2).waitFor();
    for(const [name,note] of [["指导","每周讨论实验。"],["资助","报销两次材料费。"],["反馈","提交实验结果。\n附上疑问。"]]){
      await copied.filter({hasText:name}).click();
      assert.equal(await modal.getByLabel("关系说明").inputValue(),note);
      await page.keyboard.press("Escape");
      await modal.waitFor({state:"hidden"});
    }
    assert.deepEqual(await readFile(file),saved);
    return bytes;
  });
  const en=await exercise(legacy,"cgraph",async({labels,copy,file})=>{
    await labels.nth(2).waitFor();
    const bytes=await copy("cgraphx","en");
    assert.deepEqual(await readFile(file),legacy);
    assert.equal(raw(bytes).match(/^  Description = /gm)?.length,3);
    return bytes;
  });
  await exercise(en,"cgraphx",async({page,labels,modal,save})=>{
    await page.setViewportSize({width:780,height:650});
    const fileMenu=page.locator(".cg-file-more");
    await fileMenu.click();
    assert.equal(await fileMenu.getAttribute("aria-expanded"),"true");
    await page.getByRole("button",{name:"Save as",exact:true}).click();
    const as=page.getByRole("dialog",{name:"Save as",exact:true});
    assert.equal(await as.getByLabel("Copy format").inputValue(),"cgraphx");
    assert.equal(await as.getByLabel("Syntax for this copy").inputValue(),"keep");
    await as.getByRole("button",{name:"Cancel",exact:true}).click();
    await labels.filter({hasText:"指导"}).click();
    const description=modal.getByRole("textbox",{name:"Description",exact:true});
    assert.equal(await description.inputValue(),"每周讨论实验。");
    await description.fill("");
    const data=await save();
    assert.match(raw(data),/^Co-Growth CGraphX\/1-draft.2/);
    assert(!raw(data).includes("每周讨论实验。"));
    assert(raw(data).includes("报销两次材料费。"));
  },exe,"en-US");
  const vertical=zipSync({
    "graph.txt":strToU8(body.replace("[关系]",[
      "[关系]",'& e1 | A → B | "指导"','  说明 = "一"','& e2 | A → B | "指导"','  说明 = "二"',
      '& e3 | B → A | "反馈"','  说明 = "三"'
    ].join("\n"))),
    "layout.json":strToU8(JSON.stringify({version:1,nodes:{
      A:{pos:[-135,-310],size:[270,180]},B:{pos:[-135,130],size:[270,180]}
    }}))
  });
  await exercise(vertical,"cgraphx",async({page,labels,modal,file,save})=>{
    await labels.nth(2).waitFor();
    const bounds=await labels.evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect()).sort((a,b)=>a.x-b.x)
      .map(r=>[r.left,r.right]));
    assert(bounds[0][1]<bounds[1][0]&&bounds[1][1]<bounds[2][0]);
    const same=labels.filter({hasText:"指导"});
    assert.equal(await same.count(),2);
    await same.first().click();
    assert.equal(await modal.getByLabel("关系说明").inputValue(),"一");
    await modal.getByLabel("关系说明").fill("第一次指导");
    // Delay only the recent-file update after the first write. A fast second save
    // must keep the new note even if registration of the first write is in flight.
    const endpoint="**/api/cgraph/workspace/*";
    let resume;
    const gate=new Promise(resolve=>resume=resolve);
    await page.route(endpoint,async route=>{
      await gate;await route.continue();
    },{times:1});
    try{
      await Promise.all([page.waitForRequest(endpoint),page.keyboard.press("Control+s")]);
      assert(raw(await readFile(file)).includes("第一次指导"));
      await same.nth(1).click();
      assert.equal(await modal.getByLabel("关系说明").inputValue(),"二");
      await modal.getByLabel("关系说明").fill("第二次指导");
      const response=page.waitForResponse(r=>r.request().method()==="PUT"&&r.url().includes("/cgraph/files/"));
      await page.keyboard.press("Control+s");
      resume();
      assert((await response).ok());
    }finally{resume();}
    const result=raw(await readFile(file));
    assert.match(result,/& e1 \| A → B \| "指导"\s+说明 = "第一次指导"/);
    assert.match(result,/& e2 \| A → B \| "指导"\s+说明 = "第二次指导"/);
    assert.match(result,/& e3 \| B → A \| "反馈"\s+说明 = "三"/);
    const changeDirection=async action=>{
      await page.getByRole("button",{name:"另存为",exact:true,disabled:false}).waitFor();
      const point=await page.locator('path[data-cut-edge="e3"]').evaluate(path=>{
        const p=path.getPointAtLength(path.getTotalLength()*.3).matrixTransform(path.getScreenCTM());
        return {x:p.x,y:p.y};
      });
      await page.mouse.click(point.x,point.y,{button:"right"});
      await page.getByRole("menuitem",{name:action,exact:true}).click();
      const changed=raw(await save());
      assert.equal(changed.match(/^& e[12] \| A → B \| "指导"/gm)?.length,2);
      return changed;
    };
    assert.match(await changeDirection("切换指向"),/& e3 \| A → B \| "反馈"\s+说明 = "三"/);
    assert.match(await changeDirection("切换为无向关系"),/& e3 \| A -- B \| "反馈"\s+说明 = "三"/);
    assert.match(await changeDirection("切换为有向关系"),/& e3 \| A → B \| "反馈"\s+说明 = "三"/);
  });
  if(process.env.CG_PREVIOUS_CLIENT)await exercise(legacy,"cgraph",async({labels,shot,page,file})=>{
    await labels.nth(2).waitFor();await shot("previous");
    const title=page.locator('[data-id="A"] input.node-title-input');
    await title.fill("导师（旧版保存）");await page.keyboard.press("Tab");
    await Promise.all([page.waitForResponse(r=>r.request().method()==="PUT"&&r.url().includes("/cgraph/files/")),page.keyboard.press("Control+s")]);
    const old=raw(await readFile(file));
    assert(old.includes("导师（旧版保存）"));
    for(const value of ["每周讨论实验。","报销两次材料费。","提交实验结果。\\n附上疑问。"])assert(old.includes(value),value);
  },process.env.CG_PREVIOUS_CLIENT);
  console.log("PASS CGraphX UI: A→B twice and B→A, same-name and vertical lanes, undo, redo, cut one edge, consecutive saves, workspace copy, reopen and both conversions");
}finally{await browser.close();}
