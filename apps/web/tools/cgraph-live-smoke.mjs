import assert from "node:assert/strict";
import {readFile,writeFile} from "node:fs/promises";
import {strToU8,unzipSync,zipSync} from "fflate";

export async function exerciseLiveGraph({exercise,input,raw}){
  const button=(scope,name)=>scope.getByRole("button",{name,exact:true});
  const open=page=>page.locator(".cg-file-editor .cg-run").click();
  const panel=page=>page.locator("dialog.cg-flow[open]");
  const output=page=>panel(page).locator(".cg-flow-outputs pre").first();
  const edit=page=>button(panel(page),"节点与连线").click();
  const close=async page=>{await page.keyboard.press("Escape");await panel(page).waitFor({state:"hidden"});};
  const node=(page,id)=>panel(page).locator('[data-node="'+id+'"] select');
  const line=(page,id)=>panel(page).locator('[data-edge="'+id+'"] select');
  const plan=bytes=>JSON.parse(raw(bytes).match(/^CoGrowth\.Flow = (.+)$/m)[1]);
  const run=async page=>{await open(page);await output(page).waitFor();};
  const fit=async page=>{
    assert(await panel(page).evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.querySelector(".cg-flow-body").scrollWidth<=el.querySelector(".cg-flow-body").clientWidth+1));
  };
  // Capture only the native save dialog boundary. The sample generator and all
  // subsequent opens, writes and Rust computations use the packaged application.
  const [sample,signals]=await exercise(input,"cgraphx",async({page,runs})=>{
    await open(page);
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
    for(const [title,count] of [["从标签提取主题",4],["推演文稿流程",7]]){
      await create.click();
      await Promise.all([page.waitForResponse(r=>r.url().endsWith("/cgraph/files/copy")),button(page,title).click()]);
      assert.equal(plan(data).edges.length,count);
      files.push(data);
    }
    return files;
  });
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
    await button(panel(page),"应用并运行").click();
    assert.equal(await output(page).innerText(),"初稿完成\n检查图表");
    await button(panel(page),"下一轮").click();
    assert.equal(await check.locator(".cg-flow-excluded .cg-flow-values").innerText(),"核对来源");
    await shot("live-conditions");
  });
  await exercise(sample,"cgraphx",async({page,shot,save,runs})=>{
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
    assert(raw(await save()).includes("CoGrowth.Flow ="));
    await toggle("启用本机实现");
    await page.locator(".cg-run").click();
    await page.locator(".cg-flow-outputs pre").waitFor();
    assert.equal(runs.length,1);
    console.log("PASS toggling graph.run from builder");
  });
  const expected=["节点 × 4","关系 × 3","说明 × 2","反馈 × 1"];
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
    await button(panel(page),"应用并运行").click();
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
    await body.dblclick();
    const text=body.locator('[contenteditable="true"]');
    await text.focus();await page.keyboard.press("Control+a");await page.keyboard.insertText("cat cat bird cat");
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
    await button(panel(page),"应用并运行").click();
    assert.equal(await output(page).innerText(),"反馈 × 1");
    assert.equal(await button(panel(page),"下一轮").count(),0);
    await edit(page);
    await line(page,"totals").selectOption("names");
    await button(panel(page),"应用并运行").click();
    await panel(page).getByRole("alert").filter({hasText:"分别传名称和次数"}).waitFor();
    await shot("live-error");
    await line(page,"totals").selectOption("counts");
    await line(page,"skip").selectOption("feedback");
    await button(panel(page),"应用并运行").click();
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
    await button(page,"Run").waitFor();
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
    await open(page);
    assert.equal(runs.length,0);
    await node(page,"A").selectOption("input");
    await node(page,"B").selectOption("split");
    await node(page,"C").selectOption("count");
    await line(page,"terms").selectOption("data");
    await line(page,"result").selectOption("data");
    await button(panel(page),"应用并运行").click();
    assert.equal(await output(page).innerText(),"10");
    assert.equal(runs[0].edges.length,2);
    await shot("live-custom");
    await close(page);
    assert.equal(plan(await save()).edges.length,2);
  });
  const future=rewrite(s=>s.replace('"version":1','"version":3'));
  await exercise(future,"cgraphx",async({page,runs,save})=>{
    await open(page);
    await panel(page).getByRole("alert").filter({hasText:"无法识别"}).waitFor();
    assert.equal(runs.length,0);
    await close(page);
    assert.deepEqual(plan(await save()),plan(future));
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
