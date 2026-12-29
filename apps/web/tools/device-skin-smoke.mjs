// Run after building the web app and the native Rust debug host.
// node apps/web/tools/device-skin-smoke.mjs
import assert from "node:assert/strict";
import {mkdir,mkdtemp} from "node:fs/promises";
import {join} from "node:path";
import {chromium,webkit} from "playwright";
import {root,start,stop} from "./native-test-server.mjs";

const out=join(root,".tmp","device-skin");
await mkdir(out,{recursive:true});
const cacheKey="cg.web-skin.v1",path="/api/runtime/skin";
const legacy={version:1,enabled:true,accent:"#975a32",background:"#f5f0e7",paper:"#fffdf8",font:"serif",radius:4};
const token=server=>"Bearer "+new URL(server.url).hash.slice(8);

function request(server,body,extra={}){
  const headers={authorization:token(server),"content-type":"application/json",...extra};
  return fetch(new URL(server.url).origin+path,{headers,method:body?"POST":"GET",body:JSON.stringify(body)});
}
async function read(server){
  const r=await request(server);
  assert.equal(r.status,200);
  return r.json();
}
async function restrictions(server){
  const valid={revision:0,skin:legacy};
  assert.equal((await request(server,undefined,{authorization:""})).status,403);
  assert.equal((await request(server,valid,{authorization:"Bearer invalid"})).status,403);
  assert.equal((await request(server,valid,{origin:"https://other.invalid"})).status,403);
  assert.equal((await request(server,{...valid,extra:"x".repeat(1024)})).status,413);
  for(const patch of [{version:2},{accent:"tomato"},{background:"#123"},{paper:"#xyzxyz"},
    {font:"custom"},{radius:19},{radius:-1},{enabled:1},{hideOffline:true}]){
    const r=await request(server,{revision:0,skin:{...legacy,...patch}});
    assert([400,422].includes(r.status),"reject invalid appearance "+JSON.stringify(patch));
  }
  assert.deepEqual(await read(server),{revision:0,skin:null});
}

for(const [engine,platform,locale,executablePath] of [
  [chromium,"Android","zh-CN",process.env.CG_CHROMIUM_BIN],
  [webkit,"iOS","en-US",process.env.CG_WEBKIT_BIN],
  [webkit,"macOS","zh-CN",process.env.CG_WEBKIT_BIN]
]){
  const data=await mkdtemp(join(out,platform+"-"));
  const browser=await engine.launch({headless:true,executablePath});
  let server=await start(data);
  const mobile=platform!=="macOS",errors=[];
  const open=async({cache,blocked=false}={})=>{
    const page=await browser.newPage({locale,hasTouch:mobile,isMobile:mobile,reducedMotion:"reduce",
      viewport:mobile?{width:393,height:852}:{width:1280,height:860},
      userAgent:"Mozilla/5.0 AppleWebKit/605.1.15 CoGrowthLocal/"+platform});
    page.setDefaultTimeout(8000);
    page.on("pageerror",e=>errors.push(e.message));
    await page.route(/^https?:/,route=>{
      if(new URL(route.request().url()).origin===new URL(server.url).origin)return route.continue();
      errors.push("unexpected network");return route.abort();
    });
    await page.addInitScript(({key,cache,blocked})=>{
      if(cache)localStorage.setItem(key,cache);
      if(!blocked)return;
      for(const method of ["setItem","removeItem"]){
        const original=Storage.prototype[method];
        Storage.prototype[method]=function(name,...args){
          if(name===key)throw new DOMException("cache blocked","QuotaExceededError");
          return original.call(this,name,...args);
        };
      }
    },{key:cacheKey,cache,blocked});
    await page.goto(server.url);
    const guest=page.locator(".login-panel button.secondary-button");
    await guest.waitFor();
    const editor=page.locator(".lc-settings .skin-view");
    const press=async button=>{
      await button.evaluate(el=>el.scrollIntoView({block:"center",behavior:"instant"}));
      await (mobile?button.tap():button.click());
    };
    const settings=async()=>{
      await press(guest);
      await press(mobile?page.locator(".lc-phone-tabs>button").last():page.locator(".sidebar-footer .nav-button").last());
      await press(page.locator(".lc-settings .lc-subtool summary"));
      await editor.waitFor();
    };
    const action=i=>press(editor.locator(".skin-actions button").nth(i));
    const preset=i=>editor.locator(".skin-preset").nth(i);
    const status=pattern=>editor.locator(".skin-status").filter({hasText:pattern}).waitFor();
    const commit=async()=>{await action(0);await status(/皮肤已保存|Skin saved for this app only/);};
    return {page,settings,status,action,commit,choose:i=>press(preset(i)),
      pressed:async i=>assert.equal(await preset(i).getAttribute("aria-pressed"),"true"),
      tone:()=>page.locator("html").getAttribute("data-skin-tone"),
      shot:name=>page.screenshot({path:join(out,platform+"-"+name+".png")})};
  };
  try{
    await restrictions(server);
    const first=await open({cache:"{bad JSON"});
    assert.equal(await first.tone(),null);
    await first.settings();
    await first.choose(2);
    assert.equal(await first.tone(),"dark");
    assert.deepEqual(await read(server),{revision:0,skin:null});
    // A failed write must leave the draft visible and make a later retry possible.
    let release;
    const delay=new Promise(resolve=>{release=resolve;});
    await first.page.route("**"+path,async r=>{
      await delay;
      await r.fulfill({status:500,json:{error:"storage"}});
    },{times:1});
    await first.action(0);
    try{
      await first.status(/正在保存外观|Saving appearance/);
      assert(await first.page.locator(".lc-settings .skin-actions button").first().isDisabled());
      assert.deepEqual(await read(server),{revision:0,skin:null});
    }finally{release();}
    await first.status(/外观尚未保存|appearance was not saved/);
    await first.pressed(2);
    await first.shot("unsaved");
    assert.deepEqual(await read(server),{revision:0,skin:null});
    await first.commit();
    const t=Date.now();
    await stop(server.child);
    const elapsed=Date.now()-t;
    await first.page.close();
    const old=server;
    // A brand new WebView and origin cannot recover the skin from browser storage.
    for(let attempt=0;attempt<5;attempt++){
      server=await start(data);
      if(new URL(server.url).origin!==new URL(old.url).origin)break;
      await stop(server.child);
    }
    assert.notEqual(new URL(old.url).origin,new URL(server.url).origin);
    assert.equal((await request(server,undefined,{authorization:token(old)})).status,403);
    const cold=await open({blocked:true});
    assert.equal(await cold.tone(),"dark");
    await cold.shot("cold");
    await cold.settings();
    await cold.pressed(2);
    const initial=await read(server);
    assert.equal(initial.revision,1);
    assert.equal(initial.skin.background,"#111722");
    console.log(platform+" cold read on a new port after stopping the Rust process "+elapsed+" ms after confirmation");

    // Competing windows use the same device, but cannot clobber a newer revision.
    const stale=await open({cache:JSON.stringify(legacy)});
    await stale.settings();
    await stale.pressed(2);
    await cold.choose(3);
    await cold.commit();
    await stale.choose(5);
    await stale.action(0);
    await stale.status(/其他窗口已更新外观|Another window changed/);
    await stale.pressed(5);
    await stale.shot("conflict");
    assert.equal((await read(server)).revision,2);
    await stale.action(1);
    await stale.pressed(3);
    await stale.action(2);
    await stale.commit();
    await cold.page.close();
    await stale.page.close();
    await stop(server.child);
    server=await start(data);
    const afterReset=await open({cache:JSON.stringify(legacy)});
    const cleared=await read(server);
    assert.equal(cleared.revision,3);
    assert.equal(cleared.skin.enabled,false);
    assert.equal(await afterReset.page.evaluate(key=>localStorage.getItem(key),cacheKey),null);
    await afterReset.settings();
    await afterReset.pressed(0);
    await afterReset.shot("reset");
    await afterReset.page.close();

    // A different, pre-upgrade installation may import its valid cache only once.
    await stop(server.child);
    server=await start(await mkdtemp(join(out,platform+"-legacy-")));
    const migrated=await open({cache:JSON.stringify(legacy)});
    assert.deepEqual(await read(server),{revision:1,skin:legacy});
    await migrated.settings();
    await migrated.pressed(4);
    await migrated.page.close();
    const race=await Promise.all(["#223344","#554433"].map(accent=>
      request(server,{revision:1,skin:{...legacy,accent}})));
    assert.deepEqual(race.map(r=>r.status).sort(),[200,409]);
    assert.equal((await read(server)).revision,2);
    assert.deepEqual(errors,[]);
    console.log(platform+" passed: authorization, validation, failure, retry, conflict, reset and cache migration");
  }finally{
    await browser.close();
    await stop(server.child);
  }
}
