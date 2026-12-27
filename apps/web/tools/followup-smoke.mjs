import assert from "node:assert/strict";

// A local loopback model receives the request. Re-read the persisted canvas
// through the normal API to verify draft edits, ordering and directed links.
export async function exerciseQuestions({page,click,more,shot,server,headers,view,modelCalls}){
  const panel=page.locator(".lc-explain");
  const button=name=>panel.getByRole("button",{name,exact:true});
  const textbox=name=>panel.getByRole("textbox",{name,exact:true});
  const draft=panel.getByText("卡片草稿 · 尚未入库",{exact:true});
  const canvas=async()=>{
    const resp=await fetch(server.url.origin+"/api/spaces/personal/views/"+view,{headers});
    assert.equal(resp.status,200);
    return resp.json();
  };
  const original=await canvas();
  const query="为什么叶子会变黄？";
  const next="那秋天呢？";
  const after="干旱时呢？";
  const before=modelCalls.length;
  await click("继续追问");
  assert(await button("生成回答草稿").isDisabled());
  const follow=textbox("追问内容");
  await follow.fill(next);
  await click("返回草稿");
  assert.equal(await textbox("解释").inputValue(),"已在本机修改的草稿");
  await click("继续填写追问");
  assert.equal(await follow.inputValue(),next);
  assert(!await panel.getByLabel("引用上次回答").isChecked());
  await click("生成回答草稿");await draft.waitFor();
  assert.deepEqual(modelCalls.slice(before),[{term:"叶绿体",intent:"followUp",question:next}]);
  assert.equal(await textbox("标题").inputValue(),next);
  await textbox("回答").fill("选中这一段。不要发送后面这句。");
  await click("继续追问");
  assert.equal(await follow.inputValue(),"");
  await follow.fill(after);
  await panel.getByLabel("引用上次回答").check();
  const quote=panel.getByLabel(/引文可编辑/);
  assert.equal(await quote.inputValue(),"选中这一段。不要发送后面这句。");
  await quote.fill("选中这一段。");
  await click("生成回答草稿");await draft.waitFor();
  assert.deepEqual(modelCalls.at(-1),{term:"叶绿体",intent:"followUp",question:after,context:"选中这一段。"});
  assert.equal(modelCalls.length,before+2);
  await textbox("回答").fill("这是第三张。");
  await click("上一张");
  assert.equal(await textbox("回答").inputValue(),"选中这一段。不要发送后面这句。");
  await textbox("标题").fill("秋季的变化");
  await click("上一张");
  assert.equal(await textbox("解释").inputValue(),"已在本机修改的草稿");
  await click("下一张");await click("下一张");
  assert.equal(await textbox("回答").inputValue(),"这是第三张。");
  const cancel=page.waitForEvent("dialog").then(d=>d.dismiss());
  await click("只保存本张");await cancel;
  assert.equal((await canvas()).nodes.length,original.nodes.length);
  await button("保存并连接 3 张卡片").scrollIntoViewIfNeeded();
  await shot("follow-linked");
  await click("保存并连接 3 张卡片");await panel.waitFor({state:"hidden"});
  const saved=await canvas();
  const add=saved.nodes.filter(n=>!original.nodes.some(o=>o.id===n.id));
  assert.equal(add.length,3);
  const ids=["叶绿体","秋季的变化",after].map(title=>add.find(n=>n.title===title)?.id);
  assert(ids.every(Boolean));
  assert.deepEqual(ids.map(id=>add.find(n=>n.id===id).content),
    ["已在本机修改的草稿","选中这一段。不要发送后面这句。","这是第三张。"]);
  const edges=saved.edges.filter(e=>ids.includes(e.source)||ids.includes(e.target));
  assert.equal(edges.length,2);
  for(const [i,source] of ids.slice(0,-1).entries()){
    assert(edges.some(e=>e.source===source&&e.target===ids[i+1]&&e.directed));
  }
  await more("AI 解词");
  await textbox("待解词句").fill("保留这个词句");
  await click("单次提问");
  const q=textbox("你的问题");
  assert.equal(await q.inputValue(),"");
  await q.fill(query);
  await click("解词");
  assert.equal(await textbox("待解词句").inputValue(),"保留这个词句");
  await click("单次提问");assert.equal(await q.inputValue(),query);
  await button("生成回答草稿").scrollIntoViewIfNeeded();
  await shot("single-question");
  await click("生成回答草稿");await draft.waitFor();
  assert.equal(await textbox("标题").inputValue(),query);
  assert.deepEqual(modelCalls.at(-1),{term:query,intent:"question"});
  await click("继续追问");
  await follow.fill("水分有什么影响？");
  await click("生成回答草稿");await draft.waitFor();
  assert.deepEqual(modelCalls.at(-1),{term:query,intent:"followUp",question:"水分有什么影响？"});
  await click("上一张");
  const confirm=page.waitForEvent("dialog").then(d=>d.accept());
  await click("只保存本张");await confirm;
  await panel.waitFor({state:"hidden"});
  const final=await canvas();
  assert.equal(final.nodes.length,saved.nodes.length+1);
  assert.equal(final.edges.length,saved.edges.length);
  assert(final.nodes.some(n=>n.title===query)&&!final.nodes.some(n=>n.title==="水分有什么影响？"));
  assert.equal(modelCalls.length,before+4);
  // Keep the single-draft path covered independently of the chain actions.
  await more("AI 解词");
  await textbox("待解词句").fill("蒸腾作用");
  await click("生成解释草稿");await draft.waitFor();
  assert.deepEqual(modelCalls.at(-1),{term:"蒸腾作用"});
  await textbox("解释").fill("从叶面散失水分");
  await click("保存到当前画布");await panel.waitFor({state:"hidden"});
  const once=await canvas();
  assert.equal(once.nodes.length,final.nodes.length+1);
  assert(once.nodes.some(n=>n.title==="蒸腾作用"&&n.content==="从叶面散失水分"));
  console.log("PASS independent question, follow-up, quote opt-in, back to edits, saved chain and one-card save");
}
