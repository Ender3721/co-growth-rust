import assert from "node:assert/strict";

async function decision(page,click,accept){
  const prompt=page.waitForEvent("dialog").then(async dialog=>{
    assert.match(dialog.message(),/放弃当前草稿/);
    if(accept)await dialog.accept();else await dialog.dismiss();
  });
  await click("清空草稿");await prompt;
}

export async function resumeMaterial({page,click,more,shot,read,modelCalls}){
  const before=await read(),count=modelCalls.length;
  const input=page.getByRole("textbox",{name:"原始材料",exact:true});
  const question=page.getByRole("textbox",{name:"你的问题",exact:true});
  const panel=page.locator(".lc-generate"),ai=page.locator(".lc-explain");
  const close=async target=>{await page.keyboard.press("Escape");await target.waitFor({state:"hidden"});};
  const other=page.locator(".lc-canvases .lc-main").filter({hasNotText:"联动画布"}).first();
  const current=page.locator(".lc-canvases .lc-main").filter({hasText:"联动画布"}).first();
  const change=async item=>{
    await click("我的画布");await item.click();await page.locator(".lc-canvases").waitFor({state:"hidden"});
    await page.locator(".react-flow__pane").first().waitFor();
  };
  const marker="尚未保存的观察草稿";
  await more("联图生成");assert.equal(await input.inputValue(),"");
  await input.fill(marker+"\n\n一段\n\n跳过\n\n另一段");
  await click("预览结果");
  const rows=panel.locator("article.lc-fragment");
  const third=rows.nth(2).getByRole("checkbox");
  await third.uncheck();
  await rows.nth(3).getByRole("button",{name:"编辑"}).click();
  await rows.nth(3).getByRole("textbox",{name:"标题"}).fill("改过的标题");
  await rows.nth(3).getByRole("combobox").selectOption("1");
  await close(panel);
  await more("AI 解词");await click("单次提问");
  await question.fill("为什么有年轮？");await close(ai);
  await click("其他功能");
  await page.getByText("继续本画布的联图草稿").waitFor();
  await page.getByText("继续本画布的问答草稿").waitFor();
  await shot("draft-menu");
  await close(page.locator(".lc-tools"));
  const cancel=page.waitForEvent("dialog").then(async d=>{
    assert.match(d.message(),/2 份联图或问答草稿/);await d.dismiss();
  });
  assert.equal(await page.evaluate(()=>window.__coGrowthClose?.()),"wait");
  await cancel;
  assert.equal(await page.evaluate(()=>window.__coGrowthClose?.()),"cancel");
  await change(other);await more("联图生成");
  assert.equal(await input.inputValue(),"");await close(panel);
  await more("AI 解词");assert.equal(await ai.locator(".lc-kept").count(),0);await close(ai);
  await change(current);await more("联图生成");
  await panel.getByText(/已恢复本画布/).waitFor();
  assert.equal(await rows.count(),4);
  assert(!await third.isChecked());
  assert.match(await rows.nth(3).innerText(),/改过的标题/);
  assert.match(await rows.nth(3).innerText(),/连接自第 2 张/);
  await decision(page,click,false);assert(!await third.isChecked());
  await decision(page,click,true);assert.equal(await input.inputValue(),"");
  await close(panel);
  await more("AI 解词");assert.equal(await question.inputValue(),"为什么有年轮？");
  assert(!await page.evaluate(key=>[localStorage,sessionStorage].some(s=>[key,"为什么有年轮？"].some(term=>JSON.stringify(s).includes(term))),marker));
  await decision(page,click,true);await close(ai);
  assert.equal((await read()).nodes.length,before.nodes.length);
  assert.equal(modelCalls.length,count);
  console.log("PASS two panel drafts, resume by canvas, stop native close, preserve branch edits, discard confirmation, no model request or browser storage");
}

export async function resumeQuestion({page,click,more,shot,consent,send,question,quote,calls}){
  await consent.check();assert(await send.isEnabled());
  const previous=calls.length;
  const panel=page.locator(".lc-explain");
  await page.keyboard.press("Escape");await panel.waitFor({state:"hidden"});
  await more("AI 解词");await consent.waitFor();
  assert(!await consent.isChecked());assert(await send.isDisabled());
  assert.equal(await question.inputValue(),"细胞如何分裂？");
  assert.equal(await quote.inputValue(),"只引用这一句");
  await click("返回草稿");
  assert.equal(await panel.getByRole("textbox",{name:"解释",exact:true}).inputValue(),"用户修改过的第一条，不应自动发送。");
  await click("继续填写追问");await consent.waitFor();
  await panel.evaluate(el=>{el.scrollTop=0;});
  await shot("draft-resumed");
  assert.equal(calls.length,previous);assert(!await consent.isChecked());
}
export {decision};
