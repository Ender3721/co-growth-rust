import assert from "node:assert/strict";

// Use a disposable guest profile and a fake key. Exercise the real settings
// endpoints. Simulate only the successful model response at the local boundary.
export async function exercisePersonalApi({page,click,shot,server,headers,modelCalls}){
  // Exercise both advertised connectivity states without giving the test VM
  // a route to the internet. All provider responses are local fixtures.
  const network=async value=>page.evaluate(on=>{
    if(on===null)delete navigator.onLine;
    else Object.defineProperty(navigator,"onLine",{value:on,configurable:true});
    window.dispatchEvent(new Event(navigator.onLine?"online":"offline"));
  },value);
  await network(true);
  const url=server.url.origin+"/api/model-access";
  const term=page.getByLabel("待解词句");
  const fake="sample-only-model-key";
  const config=async()=>await (await fetch(url,{headers})).json();
  const request=async data=>fetch(server.url.origin+"/api/spaces/personal/explain",{
    method:"POST",headers:{...headers,"content-type":"application/json"},body:JSON.stringify(data)});
  assert.equal((await fetch(url)).status,403);
  assert.equal((await config()).profile,null);
  const toggle=async yes=>{
    const handle=page.waitForEvent("dialog").then(async d=>{
      assert.match(d.message(),/自己的 API/);
      return yes?d.accept():d.dismiss();
    });
    await click("使用自己的 API");await handle;
  };
  await toggle(false);
  await page.getByText(/仅请求本机配置的模型/).waitFor();
  assert.equal(await term.inputValue(),"叶绿体");
  await toggle(true);
  const save=page.getByRole("button",{name:"保存 API 配置",exact:true});
  await save.waitFor();
  const set=async (host,secret)=>{
    await page.getByLabel("服务地址",{exact:true}).fill("https://"+host+"/v1");
    await page.getByLabel("模型标识",{exact:true}).fill("example-model");
    const key=page.locator(".lc-model-access input[type=password]");
    assert.equal(await key.inputValue(),"");
    await key.fill(secret);await save.click();
    await page.locator(".lc-model-recipient strong").getByText(host,{exact:true}).waitFor();
  };
  const generate=page.getByRole("button",{name:"生成解释草稿",exact:true});
  assert(await generate.isDisabled());
  await page.getByLabel("服务地址",{exact:true}).fill("http://invalid.example.com/v1");
  await page.getByLabel("模型标识",{exact:true}).fill("example-model");
  const password=page.locator(".lc-model-access input[type=password]");
  await password.fill(fake);
  await save.click();
  await page.locator(".lc-model-access [role=alert]").filter({hasText:/请输入公开的 HTTPS/}).waitFor();
  assert.equal(await password.inputValue(),"");
  assert.equal((await config()).profile,null);
  await set("first.example.com",fake);
  const first=await config();
  assert(!JSON.stringify(first).includes(fake));
  const revision=first.profile.revision;
  assert(first.profile.endpoint==="https://first.example.com/v1/chat/completions");
  const base={provider:"ai.personal",revision,input:{term:"叶绿体"},key:crypto.randomUUID()};
  assert.equal((await request(base)).status,400);
  const consent=page.getByRole("checkbox",{name:/仅这一次/});
  await consent.check();assert(await generate.isEnabled());
  await network(false);
  await page.getByText(/当前离线，已保留输入/).waitFor();
  assert(await generate.isDisabled()&&await consent.count()===0);
  assert.equal(await term.inputValue(),"叶绿体");
  await network(true);
  await consent.waitFor();
  assert(!await consent.isChecked()&&await generate.isDisabled());
  await consent.check();
  await page.getByLabel("附带上下文").check();assert(!await consent.isChecked());
  await page.getByRole("textbox",{name:"上下文",exact:true}).fill("这段内容不应外发");
  await page.getByLabel("附带上下文").uncheck();
  await click("更改 API 配置");
  assert(await generate.isDisabled());
  await set("second.example.com",fake+"-2");
  assert(!await consent.isChecked());
  const changed=await config();
  assert.notEqual(changed.profile.revision,revision);
  const stale=await request({...base,allowOutbound:true});
  assert.equal(stale.status,409);
  assert(!JSON.stringify(await stale.json()).includes(fake));
  // Another window changes the active user configuration after approval.
  await consent.check();
  const swap=await fetch(url,{method:"POST",headers:{...headers,"content-type":"application/json"},
    body:JSON.stringify({op:"save",previous:changed.profile.revision,model:"example-model",
      secret:fake+"-3",endpoint:"https://third.example.com/v1"})});
  assert(swap.ok);
  const replacement=await swap.json();
  assert(!JSON.stringify(replacement).includes(fake));
  await generate.click();
  await page.locator(".lc-model-recipient strong").getByText("third.example.com",{exact:true}).waitFor();
  await page.getByText(/API 设置已经改变/).waitFor();
  assert(!await consent.isChecked()&&await generate.isDisabled());
  assert.equal(modelCalls.length,0);
  await page.getByLabel("附带提示").check();
  await page.getByLabel("补充提示",{exact:true}).fill("简短");
  await consent.check();
  await term.fill("细胞");
  assert(!await consent.isChecked());
  await page.locator(".lc-model-review summary").click();
  const review=await page.locator(".lc-model-review").innerText();
  assert(review.includes("细胞")&&review.includes("简短")&&!review.includes("这段内容不应外发"));
  await consent.check();
  assert(!await page.evaluate(secret=>[document.body.innerText,JSON.stringify(localStorage),JSON.stringify(sessionStorage)].some(s=>s.includes(secret)),fake));
  const calls=[];
  const route="**/api/spaces/personal/explain";
  const handler=req=>{
    calls.push(req.request().postDataJSON());
    return req.fulfill({json:{title:"细胞",content:"确认后才会看到这份草稿。"}});
  };
  await page.route(route,handler);
  await generate.scrollIntoViewIfNeeded();
  await shot("personal-api");
  const viewport=page.viewportSize();
  const lang=async value=>page.evaluate(newValue=>window.dispatchEvent(new StorageEvent("storage",{
    key:"cg.ui-language",newValue,storageArea:localStorage
  })),value);
  await lang("en");
  await page.getByText("Review what will be sent",{exact:true}).waitFor();
  await page.getByRole("heading",{name:"Explain with AI",exact:true}).waitFor();
  await page.setViewportSize({width:360,height:740});
  const approval=page.getByRole("checkbox",{name:/directly to third\.example\.com/});
  await approval.scrollIntoViewIfNeeded();
  assert(!await page.locator(".lc-model-recipient,.lc-model-review,.lc-model-access").evaluateAll(
    blocks=>blocks.length!==3||blocks.some(v=>v.scrollWidth>v.clientWidth+1||v.getBoundingClientRect().right>innerWidth+1)));
  assert.equal(await page.getByLabel("Text to explain").inputValue(),"细胞");
  await shot("personal-api-narrow-en");
  await page.setViewportSize(viewport);
  await lang("zh-CN");
  await consent.waitFor();
  assert(await consent.isChecked());
  await generate.click();
  await page.getByText("卡片草稿 · 尚未入库").waitFor();
  await page.unroute(route,handler);
  assert.equal(calls.length,1);
  assert.deepEqual(calls[0].input,{term:"细胞",hint:"简短"});
  assert(calls[0].allowOutbound&&calls[0].provider==="ai.personal");
  assert.equal(calls[0].revision,replacement.profile.revision);
  assert(!JSON.stringify(calls).includes(fake));
  assert.equal(modelCalls.length,0);
  await click("修改输入");
  assert(!await consent.isChecked());
  await click("移除配置");await click("确认移除");
  await save.waitFor();
  assert.equal((await config()).profile,null);
  assert(await generate.isDisabled());
  await click("使用本机模型");
  await page.getByText(/仅请求本机配置的模型/).waitFor();
  assert.equal(await term.inputValue(),"细胞");
  await page.getByLabel("附带提示").uncheck();
  await term.fill("叶绿体");
  await network(null);
  console.log("PASS personal API: protected local settings, offline and reconnect, recipient change, per-request consent, explicit fields, draft, remove, return to local");
}
