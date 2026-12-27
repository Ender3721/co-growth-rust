import assert from "node:assert/strict";
import {decision} from "./resume-drafts-smoke.mjs";

export async function findSections({page,click,more,shot,read,modelCalls}){
  const before=await read(),calls=modelCalls.length,prior=page.viewportSize();
  const panel=page.locator(".lc-generate"),batch=panel.locator(".lc-batch");
  const area=panel.locator("textarea").first(),rows=panel.locator("article.lc-fragment");
  const first=batch.getByLabel("起始段"),last=batch.getByLabel("结束段");
  const field=batch.getByRole("searchbox");
  const range=async(a,b)=>assert.deepEqual([await first.inputValue(),await last.inputValue()],[String(a),String(b)]);
  const lang=value=>page.evaluate(newValue=>window.dispatchEvent(new StorageEvent("storage",{
    key:"cg.ui-language",newValue,storageArea:localStorage
  })),value);
  const parts=Array.from({length:241},(_,i)=>"第 "+(i+1)+" 次观察");
  parts[2]="[moss] 苔藓起初只在石头背面出现";
  parts[216]="[Moss] 同一块石头，背面依然湿润";
  parts[218]="[MOSS] 林下的苔藓向树根蔓延 🌱";
  const blocked=[];
  const packet=req=>{
    if(/Moss|苔藓|观察记录未找到/i.test(req.postData()??"")||new URL(req.url()).origin!==new URL(page.url()).origin&&/^https?:/.test(req.url()))blocked.push(req.method());
  };
  await more("联图生成");page.on("request",packet);
  try{
    await area.fill(parts.join("\n\n"));await click("预览结果");await field.waitFor();
    await field.fill("观察记录未找到");await batch.getByText(/没有找到相符/).waitFor();await range(1,200);
    await field.fill("[moss]");await batch.getByText(/第 3 段 · 匹配 1 \/ 3/).waitFor();
    await click("只选这段");await range(3,3);
    await click("下一处");await click("到这段结束");await range(217,217);
    await click("下一处");await click("到这段结束");await range(217,219);
    await click("上一处");await click("从这段开始");await range(217,219);
    await batch.scrollIntoViewIfNeeded();await shot("lookup-range");
    await lang("en");await page.setViewportSize({width:360,height:790});
    await batch.getByText("Section 217 · Match 2 of 3",{exact:true}).waitFor();
    await batch.scrollIntoViewIfNeeded();assert(!await panel.evaluate(el=>el.scrollWidth>el.clientWidth+1));
    await shot("lookup-mobile");
    await lang("zh-CN");await page.setViewportSize(prior);
    await click("预览所选范围");assert.equal(await rows.count(),3);
    assert.match(await rows.last().innerText(),/蔓延 🌱/);
    await rows.nth(1).getByRole("checkbox").uncheck();
    await click("修改材料");assert.equal(await field.inputValue(),"");await range(217,219);
    await click("返回预览");assert(!await rows.nth(1).getByRole("checkbox").isChecked());
    await decision(page,click,true);await click("关闭");await panel.waitFor({state:"hidden"});
    assert.equal((await read()).nodes.length,before.nodes.length);
    assert.equal(calls,modelCalls.length);assert.deepEqual(blocked,[]);
  }finally{page.off("request",packet);}
  console.log("PASS local literal section search, limits, narrow English, return to edited preview, no implicit command or network");
}
