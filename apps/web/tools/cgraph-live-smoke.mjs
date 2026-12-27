import assert from "node:assert/strict";
import {exerciseStructures} from "./cgraph-structures-smoke.mjs";
import {readFile,writeFile} from "node:fs/promises";
import {strToU8,unzipSync,zipSync} from "fflate";

export async function exerciseLiveGraph({exercise,input,raw}){
  const button=(scope,name)=>scope.getByRole("button",{name,exact:true});
  const open=page=>page.locator(".cg-file-editor .cg-run").click();
  const panel=page=>page.locator("dialog.cg-flow[open]");
  const output=page=>panel(page).locator(".cg-flow-outputs pre").first();
  const edit=page=>button(panel(page),"节点与连线").click();
  const close=async page=>{
    await page.keyboard.press("Escape");await panel(page).waitFor({state:"hidden"});
    if(await page.locator(".cg-stop").isVisible())await page.locator(".cg-stop").click();
  };
  const node=(page,id)=>panel(page).locator('[data-node="'+id+'"] select');
  const line=(page,id)=>panel(page).locator('[data-edge="'+id+'"] select');
  const plan=bytes=>JSON.parse(raw(bytes).match(/^CoGrowth\.Flow = (.+)$/m)[1]);
  const trace=async page=>{
    await page.locator(".cg-player .cg-trace").click();
    await output(page).waitFor();
  };
  const run=async page=>{await open(page);await trace(page);};
  const apply=async page=>{await button(panel(page),"应用并运行").click();await trace(page);};
  const fit=async page=>{
    assert(await panel(page).evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.querySelector(".cg-flow-body").scrollWidth<=el.querySelector(".cg-flow-body").clientWidth+1));
  };
  // Capture only the native save dialog boundary. The sample generator and all
  // subsequent opens, writes and Rust computations use the packaged application.
  const [sample,signals,weekly,roster]=await exercise(input,"cgraphx",async({page,runs})=>{
    await page.locator(".cg-run-setup").click();
    await node(page,"A").waitFor();
    assert.equal(runs.length,0);
    await close(page);
    await page.keyboard.press("Control+w");
    const create=button(page,"新建活图示例");
    await create.waitFor();
    let data;
    await page.route("**/api/session/cgraph/files/copy",async route=>{
      assert.equal(route.request().headers()["x-cgraph-format"],"cgraphx");
      data=route.request().postDataBuffer();
      await route.fulfill({json:null});
    });
    const files=[];
    for(const [title,count] of [["从标签提取主题",4],["推演文稿流程",7],["周会复盘",7],["整理报名名单",6]]){
      await create.click();
      await Promise.all([page.waitForResponse(r=>r.url().endsWith("/cgraph/files/copy")),button(page,title).click()]);
      assert.equal(plan(data).edges.length,count);
      files.push(data);
    }
    return files;
  });
  await exerciseStructures({weekly,roster,exercise,raw});
  await exercise(signals,"cgraphx",async({page,shot,runs})=>{
    await page.locator(".cg-run-setup").click();
    assert.equal(await node(page,"D").inputValue(),"when");
    assert.equal(await line(page,"fromD").inputValue(),"feedback");
    await close(page);
    assert.equal(runs.length,0);
    await shot("live-branches");
    await run(page);
    assert.equal(runs.length,1);
    assert.equal(await output(page).innerText(),"初稿完成\n核对来源\n检查图表\n准备发布");
    const check=panel(page).locator('[data-node="D"]');
    assert.match(await check.innerText(),/还在等待/);
    await button(panel(page),"下一轮").click();
    assert.equal(await check.locator('[data-edge="fromD"] .cg-flow-values').innerText(),"准备发布");
    await button(panel(page),"下一轮").click();
    await panel(page).getByText("第 3 / 3 轮",{exact:true}).waitFor();
    await edit(page);
    await line(page,"fromB").selectOption("");
    await apply(page);
    assert.equal(await output(page).innerText(),"初稿完成\n检查图表");
    await button(panel(page),"下一轮").click();
    assert.equal(await check.locator(".cg-flow-excluded .cg-flow-values").innerText(),"核对来源");
    await shot("live-conditions");
  });
  await exercise(sample,"cgraphx",async({page,shot,saveUnchanged,runs})=>{
    await page.locator(".cg-run").waitFor();
    const click=t=>page.getByRole("button",{name:t,exact:true}).first().click();
    const toggle=async mode=>{
      await page.getByRole("button",{name:"保存",exact:true,disabled:false}).waitFor();await page.keyboard.press("Control+w");
      await page.locator(".cg-reopen").first().waitFor();
      await click("设置");
      await click("进入构建空间");
      await page.locator(".run-app").waitFor();
      await page.getByLabel("定位模块").selectOption("graph.run");
      if(mode==="关闭本机实现")await shot("live-builder");
      await click(mode);await click("确认应用");
      await page.locator(".run-review").waitFor({state:"hidden"});
      await click("返回工作界面");
      await page.getByLabel("切换工作空间").selectOption("local-files");
      await page.locator(".cg-reopen").first().waitFor();
      assert.equal(await page.getByRole("button",{name:"新建活图示例",exact:true}).count(),mode==="关闭本机实现"?0:1);
      await page.locator(".cg-reopen").first().click();
      await page.locator('[data-id="A"] input.node-title-input').waitFor();
    };
    await toggle("关闭本机实现");
    assert.equal(await page.locator(".cg-run").count(),0);
    assert.equal(runs.length,0);
    assert(raw(await saveUnchanged()).includes("CoGrowth.Flow ="));
    await toggle("启用本机实现");
    await run(page);
    assert.equal(runs.length,1);
    console.log("PASS toggling graph.run from builder");
  });
  const expected=["节点 × 4","关系 × 3","说明 × 2","反馈 × 1"];
  // The same native report drives the document canvas and the full trace.
  // Do not substitute a second evaluator or a mock response for this test.
  await exercise(sample,"cgraphx",async({page,shot,file,runs,save})=>{
    const player=page.locator(".cg-player");
    const track=player.locator('input[type="range"]');
    const packet=id=>page.locator('[data-wire="'+id+'"] .cg-packet text');
    const card=id=>page.locator('[data-run-node="'+id+'"]');
    const seek=async value=>track.evaluate((e,v)=>{
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value").set.call(e,String(v));
      e.dispatchEvent(new Event("input",{bubbles:true}));
    },value);
    const stopped=()=>page.locator('.cg-player[data-paused="true"]').waitFor();
    const finish=async()=>{
      await player.locator("select").selectOption("4");
      await page.locator('.cg-player[data-finished="true"]').waitFor({timeout:16000});
    };
    assert.equal(await player.count(),0);
    await open(page);await packet("terms").waitFor();
    assert.equal(await panel(page).count(),0);
    await player.locator(".cg-play-rate").selectOption("0.5");
    const move=()=>packet("terms").evaluate(e=>e.parentNode.getAttribute("transform"));
    const p=await move();
    await page.waitForFunction(start=>document.querySelector('[data-wire="terms"] .cg-packet')?.getAttribute("transform")!==start,p);
    await player.locator(".cg-play").click();await stopped();
    const paused=await move();
    assert.equal(await card("B").locator(".cg-card-values span").count(),0,"B must wait for the first packet");
    await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))));
    assert.equal(await move(),paused);
    await player.locator(".cg-play").click();
    await card("B").getByText(expected[0],{exact:true}).waitFor();
    await player.locator(".cg-play").click();await stopped();
    await seek(2);await seek(1);
    const freeze=await move();
    await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))));
    assert.equal(await move(),freeze);
    assert.equal(await packet("terms").textContent(),"节点");
    assert.equal(await packet("totals").textContent(),"4");
    assert.equal(await page.locator(".cg-wire").count(),4);
    assert.equal(await card("C").locator(".cg-card-values span").count(),0);
    await shot("live-stream");
    await player.locator(".cg-next").click();
    assert.equal(await packet("terms").textContent(),"关系");
    assert.equal(await packet("totals").textContent(),"3");
    assert.equal(await page.locator(".cg-packet").count(),2);
    await seek(5);assert.equal(await packet("result").textContent(),expected[0]);
    await seek(7);assert.equal(await packet("skip").textContent(),"节点");
    assert.equal(await card("C").locator(".cg-card-values").innerText(),expected[0]);
    await shot("live-return");
    await player.locator(".cg-next").click();
    assert.match(await card("A").innerText(),/已排除.*节点/);
    await player.locator(".cg-prev").click();
    assert.equal(await packet("skip").textContent(),"节点");
    for(const width of [320,390,720,1024,1366]){
      await page.setViewportSize({width,height:820});
      await page.evaluate(()=>new Promise(ok=>requestAnimationFrame(()=>requestAnimationFrame(()=>ok()))));
      assert(await player.evaluate(p=>{
        const box=p.getBoundingClientRect();
        const free=[...document.querySelectorAll(".canvas-bottom-controls,.react-flow__controls")].every(elem=>{
          const r=elem.getBoundingClientRect();
          return !r.width||r.left>=box.right||r.right<=box.left||r.bottom<=box.top||r.top>=box.bottom;
        });
        return free&&box.left>=0&&box.right<=innerWidth+1&&p.scrollWidth<=p.clientWidth+1;
      }),"player must not cover canvas controls at "+width);
    }
    await player.locator(".cg-play").click();await finish();
    assert.deepEqual(await card("C").locator(".cg-card-values span").allInnerTexts(),expected);
    assert.equal(await page.locator(".cg-packet").count(),0);
    await shot("live-list");
    await player.locator(".cg-focus").click();
    await page.waitForFunction(()=>document.querySelector('.cg-player')?.dataset.paused==="true");
    assert.equal(await page.locator(".react-flow__node.selected").count(),0);
    assert.equal(runs.length,1);
    assert(!(await page.title()).startsWith("*"));
    await player.locator(".cg-toggle-back").click();
    await finish();
    assert.equal(runs.length,2);
    assert.equal(runs[1].edges.length,3);
    assert.equal(await card("C").locator(".cg-card-values").innerText(),expected[0]);
    assert(!(await page.title()).startsWith("*"));
    assert.deepEqual(await readFile(file),Buffer.from(sample));
    await player.locator(".cg-toggle-back").click();
    await card("B").locator("select").selectOption("lowest");
    await finish();
    assert.deepEqual(await card("C").locator(".cg-card-values span").allInnerTexts(),[...expected].reverse());
    assert((await page.title()).startsWith("*"));
    const contents=page.locator('[data-id="A"] .node-main-content');
    await contents.dblclick();
    await contents.locator('[contenteditable="true"]').focus();
    await page.keyboard.press("Control+a");await page.keyboard.insertText("雨 风 雨 雨");
    await page.waitForRequest(r=>r.url().includes("/cgraph/run/")&&r.postDataJSON().nodes[0].text==="雨 风 雨 雨");
    await finish();
    assert.deepEqual(await card("C").locator(".cg-card-values span").allInnerTexts(),["风 × 1","雨 × 3"]);
    const beforeSave=runs.length;
    const stored=await save();
    assert(!raw(stored).includes("雨 × 3"));
    assert.equal(plan(stored).nodes[1].op,"lowest");
    assert.equal(plan(stored).edges.length,4);
    await seek(3);
    const rename=page.locator('[data-id="B"] .node-title-input');
    await rename.fill("按词频选择");await rename.press("Tab");
    await player.locator(".cg-focus").getByText("按词频选择",{exact:true}).waitFor();
    assert.equal(await track.inputValue(),"3");
    await player.locator(".cg-stop").click();
    assert.equal(await page.locator(".cg-card-live,.cg-wire,.cg-player").count(),0);
    assert.equal(runs.length,beforeSave);
    await save();
    await page.keyboard.press("Control+w");
    await page.getByLabel("搜索本地空间").fill("按词频选择");
    await page.locator(".cg-reopen .cg-structure").first().waitFor();
    await button(page,"打开 AB.cgraphx").click();
    const found=page.locator('.react-flow__node.selected[data-id="B"]');
    await found.waitFor();
    assert.equal(runs.length,beforeSave);
    await open(page);
    await player.locator(".cg-play").waitFor();
    assert.equal(await card("B").locator("select").inputValue(),"lowest");
    assert.equal(await found.count(),1);
    assert.equal(runs.length,beforeSave+1);
    console.log("PASS local search reopens a saved flow at the matching node without running or losing focus");
    console.log("PASS canvas playback: real moving packets, parallel names and counts, feedback after delivery, pause, step, seek, auto-update, no persisted result");
  });
  const saved=await exercise(sample,"cgraphx",async({page,shot,file,runs})=>{
    await page.locator(".cg-run").waitFor();
    assert.equal(runs.length,0);
    await shot("live-canvas");
    await run(page);
    assert.equal(runs.length,1);
    assert.deepEqual(runs[0].nodes.map(n=>n.text!==undefined),[true,false,false]);
    assert(!JSON.stringify(runs[0]).includes("description"));
    assert.equal(await output(page).innerText(),expected.join("\n"));
    // Keep the test isolated from the user's real clipboard.
    await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{
      writeText:async text=>{window.testCopy=text;}
    }}));
    await button(panel(page),"复制结果").click();
    assert.equal(await page.evaluate(()=>window.testCopy),expected.join("\n"));
    assert.equal(await panel(page).locator('[data-edge="terms"] .cg-flow-values').innerText(),"节点 · 关系 · 反馈 · 说明");
    assert.equal(await panel(page).locator('[data-edge="totals"] .cg-flow-values').innerText(),"4 · 3 · 1 · 2");
    assert.equal(await panel(page).locator('[data-edge="skip"] .cg-flow-values').innerText(),"节点");
    await button(panel(page),"下一轮").click();
    assert.equal(await panel(page).locator(".cg-flow-excluded .cg-flow-values").innerText(),"节点");
    assert.equal(await panel(page).locator('[data-edge="terms"] .cg-flow-values').innerText(),"关系 · 反馈 · 说明");
    await fit(page);
    await shot("live-trace");
    await button(panel(page),"上一轮").click();
    await button(panel(page),"回放").click();
    await panel(page).getByText("第 2 / 4 轮",{exact:true}).waitFor();
    await button(panel(page),"暂停").click();
    assert.equal(runs.length,1);
    assert.deepEqual(await readFile(file),Buffer.from(sample));
    await edit(page);
    await shot("live-settings");
    await node(page,"B").selectOption("lowest");
    await apply(page);
    assert.equal(await output(page).innerText(),[...expected].reverse().join("\n"));
    assert.equal(runs.length,2);
    await close(page);
    await page.keyboard.press("Control+w");
    await page.getByRole("dialog",{name:"保存对文件的修改？"}).waitFor();
    await page.keyboard.press("Escape");
    assert.deepEqual(await readFile(file),Buffer.from(sample));
    await run(page);
    assert.equal(await output(page).innerText(),[...expected].reverse().join("\n"));
    const write=page.waitForResponse(r=>r.request().method()==="PUT"&&r.url().includes("/cgraph/files/"));
    await page.keyboard.press("Control+s");
    assert((await write).ok());
    await panel(page).getByText("文件已保存",{exact:true}).waitFor();
    const bytes=await readFile(file);
    assert.equal(plan(bytes).nodes[1].op,"lowest");
    assert(!raw(bytes).includes("节点 × 4"));
    await close(page);
    const body=page.locator('[data-id="A"] .node-main-content');
    const text=await selectBeforePaint(page,body);
    await page.keyboard.insertText("cat cat bird cat");
    await run(page);
    assert.equal(await output(page).innerText(),"bird × 1\ncat × 3");
    await close(page);
    await body.dblclick();
    await text.focus();await page.keyboard.press("Control+a");await page.keyboard.insertText("[完成] [完成]");
    await run(page);
    assert.equal(await output(page).innerText(),"[完成] × 2");
    assert.equal(await panel(page).locator(".cg-flow-input pre").first().textContent(),"[完成] [完成]");
    assert.deepEqual(await readFile(file),bytes);
    return bytes;
  });
  const classic=await exercise(saved,"cgraphx",async({page,shot,runs,copy})=>{
    assert.equal(runs.length,0);
    await run(page);
    assert.equal(await output(page).innerText(),[...expected].reverse().join("\n"));
    await edit(page);
    await line(page,"skip").selectOption("");
    await apply(page);
    assert.equal(await output(page).innerText(),"反馈 × 1");
    assert.equal(await button(panel(page),"下一轮").count(),0);
    await edit(page);
    await line(page,"totals").selectOption("names");
    await button(panel(page),"应用并运行").click();
    await page.locator(".cg-player [role=alert]").filter({hasText:"分别传名称和次数"}).waitFor();
    assert.equal(await page.locator(".cg-wire").count(),0);
    await button(page.locator(".cg-player"),"节点与连线").click();
    await panel(page).getByRole("alert").filter({hasText:"分别传名称和次数"}).waitFor();
    await shot("live-error");
    await line(page,"totals").selectOption("counts");
    await line(page,"skip").selectOption("feedback");
    await apply(page);
    assert.equal(await output(page).innerText(),[...expected].reverse().join("\n"));
    await close(page);
    return copy("cgraph","zh");
  });
  async function editEarlier(app,bytes,extension,label){
    if(!app)return bytes;
    return exercise(bytes,extension,async({page,file,runs})=>{
      assert.equal(await page.locator(".cg-run").count(),0);
      const title=page.locator('[data-id="A"] input.node-title-input');
      await title.fill(label);
      await page.keyboard.press("Tab");
      await page.waitForFunction(()=>document.title.startsWith("*"));
      const write=page.waitForResponse(r=>r.request().method()==="PUT"&&r.url().includes("/cgraph/files/"));
      await page.keyboard.press("Control+s");
      assert((await write).ok());
      await page.waitForFunction(()=>!document.title.startsWith("*"));
      const edited=await readFile(file);
      assert(raw(edited).includes(label));
      assert.deepEqual(plan(edited),plan(bytes));
      assert.equal(runs.length,0);
      return edited;
    },app);
  }
  const edited=await editEarlier(process.env.CG_PREVIOUS_CLIENT,classic,"cgraph","旧版编辑过的输入");
  const restored=await exercise(edited,"cgraph",async({page,runs,copy})=>{
    await page.locator(".cg-file-editor .cg-file-name").waitFor();
    assert.equal(await page.locator(".cg-run").count(),0);
    assert.equal(runs.length,0);
    return copy("cgraphx","en");
  });
  const earlierX=await editEarlier(process.env.CG_PREVIOUS_X_CLIENT,restored,"cgraphx","静态版编辑过的输入");
  await exercise(earlierX,"cgraphx",async({page,shot,runs})=>{
    await page.getByRole("button",{name:/^Run .+/}).first().waitFor();
    assert.equal(runs.length,0);
    assert.equal(await page.locator(".cg-file-editor .graph-relation-label").count(),4);
    assert.equal(plan(earlierX).edges.length,4);
    await run(page);
    assert.equal(await output(page).innerText(),[...expected].reverse().join("\n"));
    await button(panel(page),"Nodes and connections").click();
    await page.setViewportSize({width:390,height:844});
    await fit(page);
    await shot("live-narrow");
  },undefined,"en-US");
  const rewrite=fn=>{
    const files=unzipSync(sample);
    files["graph.txt"]=strToU8(fn(raw(sample)));
    return zipSync(files);
  };
  const blank=rewrite(s=>s.replace(/^CoGrowth\.Flow = .+$/m,""));
  await exercise(blank,"cgraphx",async({page,runs,shot,save})=>{
    await page.locator(".cg-run-setup").click();
    assert.equal(runs.length,0);
    await node(page,"A").selectOption("input");
    await node(page,"B").selectOption("split");
    await node(page,"C").selectOption("count");
    await line(page,"terms").selectOption("data");
    await line(page,"result").selectOption("data");
    await apply(page);
    assert.equal(await output(page).innerText(),"10");
    assert.equal(runs[0].edges.length,2);
    await shot("live-custom");
    await close(page);
    assert.equal(plan(await save()).edges.length,2);
  });
  const future=rewrite(s=>s.replace('"version":1','"version":3'));
  await exercise(future,"cgraphx",async({page,runs,saveUnchanged})=>{
    await page.locator(".cg-run-setup").click();
    await panel(page).getByRole("alert").filter({hasText:"无法识别"}).waitFor();
    assert.equal(runs.length,0);
    await close(page);
    assert.deepEqual(plan(await saveUnchanged()),plan(future));
  });
  await exercise(sample,"cgraphx",async({page,file,runs})=>{
    await page.locator(".cg-run-setup").click();
    await node(page,"B").selectOption("lowest");
    // Simulate a concurrent edit. A failed native write must leave the new plan dirty.
    await writeFile(file,signals);
    await page.keyboard.press("Control+s");
    await panel(page).getByText("未能保存，请关闭面板查看文件提示。",{exact:true}).waitFor();
    assert.equal(runs.length,0);
    await close(page);
    assert.deepEqual(await readFile(file),Buffer.from(signals));
    assert((await page.title()).startsWith("*"));
    await page.locator(".cg-run-setup").click();
    assert.equal(await node(page,"B").inputValue(),"lowest");
    await close(page);
    await page.keyboard.press("Control+w");
    await page.getByRole("dialog",{name:"保存对文件的修改？"}).waitFor();
  });
  console.log("PASS Live graph: no auto-run, native Rust rounds, typed parallel wires, feedback, replay, current draft, settings-only save and conflict, reversible conversion, custom pipeline, English mobile and future metadata");
  if(process.env.CG_PREVIOUS_CLIENT&&process.env.CG_PREVIOUS_X_CLIENT)console.log("PASS Earlier .cgraph and .cgraphx editors resaved the plan before a fresh bilingual run");
}

// Reproduce the race without relying on machine speed or an arbitrary delay.
async function selectBeforePaint(page, body) {
  await page.evaluate(() => {
    const next = window.requestAnimationFrame.bind(window), cancel = window.cancelAnimationFrame.bind(window);
    const frames = new Map();
    let handle = -1;
    window.addEventListener("dblclick", () => {
      window.requestAnimationFrame = cb => { frames.set(--handle, cb); return handle; };
      window.cancelAnimationFrame = id => { if (!frames.delete(id)) cancel(id); };
    }, { capture: true, once: true });
    window.flushEditFrames = async () => {
      window.requestAnimationFrame = next;
      window.cancelAnimationFrame = cancel;
      for (const cb of frames.values()) next(cb);
      await new Promise(done => next(() => next(done)));
      return handle < -1;
    };
  });
  await body.dblclick();
  const editor = body.locator('[contenteditable="true"]');
  await editor.focus();
  await page.keyboard.press("Control+a");
  const read = () => editor.evaluate(el => el === document.activeElement && window.getSelection()?.toString());
  const selected = await read();
  assert.ok(selected);
  assert.ok(await page.evaluate(() => window.flushEditFrames()));
  assert.equal(await read(), selected, "a late double-click must leave the newer selection intact");
  return editor;
}
