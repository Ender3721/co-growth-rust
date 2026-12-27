import assert from "node:assert/strict";

export async function reviewBranches({page,click,more,apply,shot,read}){
  await more("联图生成");
  const panel=page.locator(".lc-generate");
  const source=panel.getByRole("textbox",{name:"原始材料",exact:true});
  const text=["老师：怎样观察植物？","小林：根系","https://example.org/roots","10:30 集合","重复：跳过这句",
    "小唐：叶片","小周：这是根毛","Jane Doe:","观察气孔"].join("\n");
  await source.fill(text);
  await click("更换方式");
  await page.locator(".run-info .run-row",{hasText:"按对话分切"}).getByText("换用").click();
  await apply();await click("返回工作界面");
  assert.equal(await source.inputValue(),text);
  await click("预览结果");
  const rows=panel.locator("article.lc-fragment");
  assert.equal(await rows.count(),6);
  const row=n=>rows.nth(n-1);
  const keep=n=>row(n).getByRole("checkbox");
  const button=label=>panel.getByRole("button",{name:label,exact:true});
  const submit=button("确认放入画布");
  const before=await read();
  await click("全不选");assert(await submit.isDisabled());
  await click("全选");
  await keep(3).uncheck();
  const parent=async(n,p)=>{
    await row(n).getByRole("button",{name:"编辑"}).click();
    const sel=row(n).getByRole("combobox");
    assert.equal(await sel.locator('option[value="'+(n-1)+'"]').count(),0);
    await sel.selectOption(String(p-1));
  };
  await parent(5,2);
  await row(5).getByRole("textbox",{name:"标题"}).fill("根毛");
  const body=row(5).getByRole("textbox",{name:"卡片正文"});
  await body.fill(" ");assert(await submit.isDisabled());
  await body.fill("吸收水分");assert(await submit.isEnabled());
  await click("完成");await parent(6,4);await click("完成");
  assert.equal(await row(5).locator("small").innerText(),"连接自第 2 张");
  await keep(2).uncheck();
  await row(5).getByRole("status").waitFor();
  assert.equal(await row(5).locator("small").innerText(),"连接自第 1 张");
  await keep(2).check();
  assert.equal(await row(5).locator("small").innerText(),"连接自第 2 张");
  await click("修改材料");assert.equal(await source.inputValue(),text);
  await click("返回预览");
  assert(!await keep(3).isChecked());
  assert.equal(await panel.locator(".lc-outline button").count(),5);
  const circles=panel.locator(".lc-outline button");
  assert(await circles.evaluateAll(items=>items.every(item=>{
    const s=getComputedStyle(item);
    return s.backgroundColor!=="rgba(0, 0, 0, 0)"&&s.borderRadius==="50%";
  })));
  await button("查看第 5 张").click();assert(await row(5).evaluate(n=>n===document.activeElement));
  assert.equal((await read()).nodes.length,before.nodes.length);
  await panel.evaluate(p=>{p.scrollTop=0;});
  await shot("branch-review");
  const prev=page.viewportSize();
  const lang=value=>page.evaluate(newValue=>window.dispatchEvent(new StorageEvent("storage",{
    key:"cg.ui-language",newValue,storageArea:localStorage
  })),value);
  await lang("en");await page.setViewportSize({width:360,height:740});
  await panel.getByRole("heading",{name:"Generate a graph"}).waitFor();
  await panel.getByRole("button",{name:"Go to card 5"}).click();
  await row(5).getByRole("button",{name:"Edit"}).click();
  await row(5).getByRole("combobox",{name:"Parent card"}).scrollIntoViewIfNeeded();
  assert(!await panel.evaluate(p=>p.scrollWidth>p.clientWidth+1));
  await shot("branch-mobile-en");
  await page.setViewportSize(prev);await lang("zh-CN");await submit.click();
  await panel.waitFor({state:"hidden"});
  const saved=await read();
  const add=saved.nodes.filter(n=>!before.nodes.some(old=>old.id===n.id));
  assert.equal(add.length,5);
  const byName=title=>add.find(n=>n.title===title);
  assert(!byName("重复"));
  assert.equal(byName("小林").content,"根系\nhttps://example.org/roots\n10:30 集合");
  assert.equal(byName("根毛").content,"吸收水分");
  const links=saved.edges.filter(e=>add.some(n=>e.source===n.id||e.target===n.id));
  assert.equal(links.length,4);
  for(const [from,to] of [["老师","小林"],["老师","小唐"],["小林","根毛"],["小唐","Jane Doe"]]){
    const a=byName(from),b=byName(to);
    assert(links.some(e=>e.source===a.id&&e.target===b.id&&e.directed));
    assert(a.x<b.x);
  }
  assert.notEqual(byName("根毛").y,byName("Jane Doe").y);
  // Leave the original providers active for the builder and restart checks.
  await more("联图生成");await click("更换方式");
  await page.locator(".run-info .run-row",{hasText:"按段落分切"}).getByText("换用").click();
  await apply();await click("返回工作界面");
  await panel.getByText("按段落分切 · 首段发散",{exact:true}).waitFor();
  await click("关闭");await panel.waitFor({state:"hidden"});
  console.log("PASS conversation to branched graph, preserve source, selected subset, edited contents, restored parents and five persisted cards");
}
