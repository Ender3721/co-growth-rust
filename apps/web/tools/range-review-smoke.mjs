import assert from "node:assert/strict";

export async function reviewRange({page,click,more,shot,read,modelCalls}){
  const before=await read(),calls=modelCalls.length,prior=page.viewportSize();
  const panel=page.locator(".lc-generate"),batch=panel.locator(".lc-batch");
  const area=panel.locator("textarea").first(),rows=panel.locator("article.lc-fragment");
  const first=batch.getByLabel("起始段"),last=batch.getByLabel("结束段");
  const preview=panel.getByRole("button",{name:"预览所选范围"});
  const text=Array.from({length:205},(_,i)=>"观察记录 "+(i+1)).join("\n\n");
  const submit=async()=>{await click("确认放入画布");await panel.waitFor({state:"hidden"});};
  const close=async()=>{await page.keyboard.press("Escape");await panel.waitFor({state:"hidden"});};
  await more("联图生成");
  await area.fill(text);await click("预览结果");await first.waitFor();
  assert.equal(await first.inputValue(),"1");assert.equal(await last.inputValue(),"200");
  for(const value of ["0","201","1.5","-2","","2e1"]){
    await last.fill(value);assert(await preview.isDisabled());
  }
  await last.fill("205");await first.fill("206");assert(await preview.isDisabled());
  await last.fill("203");await first.fill("201");assert(await preview.isEnabled());
  await page.setViewportSize({width:360,height:740});
  await preview.scrollIntoViewIfNeeded();
  assert(!await panel.evaluate(el=>el.scrollWidth>el.clientWidth+1));
  await shot("range-picker");
  await preview.click();assert.equal(await rows.count(),3);
  await rows.nth(1).getByRole("checkbox").uncheck();
  await close();await more("联图生成");assert(!await rows.nth(1).getByRole("checkbox").isChecked());
  await click("修改材料");await first.fill("200");
  const prompt=page.waitForEvent("dialog").then(async d=>{assert.match(d.message(),/重置本批预览/);await d.dismiss();});
  await preview.click();await prompt;await first.fill("201");await click("返回预览");
  assert(!await rows.nth(1).getByRole("checkbox").isChecked());
  const keep=batch.getByRole("checkbox");assert(await keep.isChecked());
  await batch.scrollIntoViewIfNeeded();
  await shot("range-continue");
  await page.setViewportSize(prior);
  assert.equal((await read()).nodes.length,before.nodes.length);
  await submit();await more("联图生成");await first.waitFor();
  assert.equal(await first.inputValue(),"204");assert.equal(await last.inputValue(),"205");
  assert.equal(await area.inputValue(),text);
  await preview.click();assert.equal(await rows.count(),2);assert.equal(await keep.count(),0);
  await submit();await more("联图生成");assert.equal(await area.inputValue(),"");await close();
  const next=await read();
  const added=next.nodes.filter(n=>!before.nodes.some(old=>old.id===n.id));
  assert.deepEqual(added.map(n=>n.content).sort(),[201,203,204,205].map(i=>"观察记录 "+i));
  assert.equal(next.edges.length,before.edges.length+2);
  const graph=i=>added.find(n=>n.content==="观察记录 "+i).identity.graph.id;
  assert.equal(graph(201),graph(203));assert.equal(graph(204),graph(205));
  assert.notEqual(graph(201),graph(204));
  assert.equal(modelCalls.length,calls);
  console.log("PASS 205 sections, invalid ranges, partial batch, canceled edits, resume after save, two distinct graphs");
}
