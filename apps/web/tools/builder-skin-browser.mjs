// Run after cargo build -p co-growth-local and pnpm --filter @co-growth/web build.
// pnpm --filter @co-growth/web exec node tools/builder-skin-browser.mjs
import { chromium } from "playwright";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import assert from "node:assert/strict";

const root=fileURLToPath(new URL("../../../",import.meta.url));
const output=join(root,".tmp","builder-skin-browser");
await mkdir(output,{recursive:true});
const data=await mkdtemp(join(output,"files-"));
const server=spawn(join(root,"target","debug","co-growth-local"+(process.platform==="win32"?".exe":"")),[],{
  cwd:data,windowsHide:true,stdio:["ignore","pipe","inherit"],
  env:{...process.env,CO_GROWTH_WEB:join(root,"apps","web","dist"),CO_GROWTH_PORT:"0",CO_GROWTH_NO_OPEN:"1",CO_GROWTH_DATA:data}
});
const themes={
  classic:null,
  dark:{accent:"#7cb7fe",paper:"#18273b",background:"#101920"},
  custom:{accent:"#f6d779",paper:"#fff8ed",background:"#f6eee3"}
};

// Canvas resolves both color-mix() and device RGB to the same sRGB scale.
async function check(page,selector,background){
  const row=await page.locator(selector).first().evaluate((el,expected)=>{
    const c=document.createElement("canvas").getContext("2d",{willReadFrequently:true});
    function rgba(color){
      c.clearRect(0,0,1,1);c.fillStyle=color;c.fillRect(0,0,1,1);
      return [...c.getImageData(0,0,1,1).data];
    }
    const luminance=rgb=>rgb.slice(0,3).map(v=>v/255)
      .map(v=>v<=.04045?v/12.92:Math.pow((v+.055)/1.055,2.4))
      .reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],.05);
    const style=getComputedStyle(el),rect=el.getBoundingClientRect();
    let bg=rgba(style.backgroundColor);
    for(let p=el.parentElement;bg[3]===0&&p;p=p.parentElement)bg=rgba(getComputedStyle(p).backgroundColor);
    const ratio=luminance(rgba(style.color))/luminance(bg);
    return {bg,contrast:Math.max(ratio,1/ratio),visible:rect.width>0&&rect.height>0,
      surface:expected?bg.join()===rgba(expected).join():true};
  },background);
  assert(row.visible&&row.surface&&row.contrast>=4.5,selector+" "+JSON.stringify(row));
  return row.contrast;
}
async function fit(page,selectors){
  const clipped=await page.locator(selectors).evaluateAll(all=>all.filter(el=>{
    const r=el.getBoundingClientRect();
    return r.left<-.5||r.top<-.5||r.right>innerWidth+.5||r.bottom>innerHeight+.5||el.scrollWidth>el.clientWidth+1;
  }).map(el=>el.className||el.tagName));
  assert.deepEqual(clipped,[]);
}
const results=[];
let browser;
try {
  let url="",buffer="";
  for await(const chunk of server.stdout.iterator({destroyOnReturn:false})){
    buffer+=chunk;url=buffer.match(/http:\/\/127\.0\.0\.1:\d+\/#unlock=[0-9a-f-]{72}/)?.[0];
    if(url)break;
  }
  assert(url,"Local server did not start");
  const origin=new URL(url).origin;
  const endpoint=origin+"/api/runtime/skin";
  const headers={authorization:"Bearer "+new URL(url).hash.slice(8),"content-type":"application/json"};
  browser=await chromium.launch(process.platform==="win32"?{channel:"msedge"}:{});
  for(const [width,height] of [[320,640],[393,800],[640,320],[1366,800]])for(const [name,skin] of Object.entries(themes)){
    const mobile=width<1000,id=name+"-"+width;
    const page=await browser.newPage({viewport:{width,height},locale:"zh-CN",hasTouch:mobile,
      userAgent:mobile?"CoGrowthLocal/Android":undefined,reducedMotion:"reduce"});
    page.setDefaultTimeout(6000);
    const errors=[],ratios=[];
    page.on("pageerror",e=>errors.push(e.message));
    const shot=key=>page.screenshot({path:join(output,id+"-"+key+".png")});
    const press=async selector=>{
      await (mobile?page.locator(selector).tap():page.locator(selector).click());
      await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
    };
    const sample=async (selector,bg)=>ratios.push(await check(page,selector,bg));
    try {
      await page.route("**/*",route=>new URL(route.request().url()).origin===origin?route.continue():route.abort());
      // The isolated device database outlives each page, including a reset to classic.
      const current=await fetch(endpoint,{headers});
      assert.equal(current.status,200);
      const {revision}=await current.json();
      const selected={version:1,enabled:!!skin,font:"system",radius:6,
        accent:"#0f7b67",paper:"#ffffff",background:"#f3f5f3",...skin};
      const applied=await fetch(endpoint,{method:"POST",headers,body:JSON.stringify({revision,skin:selected})});
      assert.equal(applied.status,200);
      assert.equal((await applied.json()).revision,revision+1);
      await page.goto(url);
      const home=page.getByRole("button",{name:"构建空间",exact:true}).first();
      await page.getByRole("button",{name:/暂不登录/}).click();
      await home.click();
      const map=".run-modes button:first-child",list=".run-modes button:last-child";
      assert.equal(await page.locator(list).getAttribute("aria-pressed"),String(mobile));
      if(!mobile)await press(list);
      await sample(list+"[aria-pressed=true]",skin?.accent);
      await sample(".run-return");
      await page.locator(".run-search input").fill("ai.local");
      await press('.run-item[data-id="ai.local"]');
      if(mobile){
        await sample(".run-technical > summary");
        await press(".run-technical > summary");
      }
      await sample(".run-info h2",skin?.paper);
      await sample(".run-info code");
      await sample(".mm-fact-title");
      await sample(".mm-facts summary");
      await fit(page,".run-header,.run-close,.run-columns aside");
      await shot("detail");
      await press(".run-close");
      assert.equal(await page.locator(".run-search input").inputValue(),"ai.local");
      await press(map);
      await page.locator(".mm-tile").first().waitFor();
      await sample(map+"[aria-pressed=true]",skin?.accent);
      await sample(".mm-tools button[aria-pressed=true]",skin?.accent);
      await sample(".mm-levels button[data-tier=base]");
      await sample(".mm-controls button[title='放大']",skin?.paper??"#ffffff");
      await sample(".mm-footer",skin?.paper??"#ffffff");
      await sample(".mm-tile .mm-name",skin?.paper??"#ffffff");
      await fit(page,".run-header,.mm-root,.mm-levels,.mm-footer,.mm-controls");
      await page.locator(".react-flow__edge-path").first().waitFor({state:"attached"});
      assert(await page.locator(".react-flow__edge-path").evaluateAll(paths=>paths.every(path=>{
        const end=path.getAttribute("marker-end")?.match(/#([^']+)'/);
        return getComputedStyle(path).stroke!=="none"&&end&&document.getElementById(end[1]);
      })),"Broken wire or marker");
      await press(".mm-controls button[title='适应全图']");
      if(mobile&&height>width){
        assert(await page.locator(".mm-board").evaluate(board=>{
          const bounds=board.getBoundingClientRect();
          return [...board.querySelectorAll(".mm-tile")].every(tile=>{
            const r=tile.getBoundingClientRect();
            return r.top>=bounds.top&&r.bottom<=bounds.bottom&&r.left>=bounds.left&&r.right<=bounds.right;
          });
        }),"Module outside fitted portrait diagram");
      }
      await shot("map");
      await press(".mm-levels button[data-tier=base]");
      await sample(".mm-levels button[data-tier=base][aria-pressed=true] b",skin?.accent);
      await press(".mm-levels button:first-child");
      await press(".mm-controls button[title='放大']");
      await page.locator(".run-locate").selectOption("ai.local");
      await page.locator(".run-close").waitFor();
      await sample(".mm-facts summary");
      await fit(page,".run-close,.run-columns aside");
      if(mobile){
        const board=await page.locator(".mm-board").boundingBox();
        const controls=await page.locator(".mm-controls").boundingBox();
        assert(board.height>=70&&controls.y>=board.y+board.height,"Map controls obscure modules");
      }
      await shot("locate");
      await press(".run-close");
      await press(list);
      await press(".run-return");
      await home.waitFor();
      assert.equal(await page.locator(".run-app").count(),0);
      assert.deepEqual(errors,[]);
      results.push({id,minimumContrast:Math.min(...ratios).toFixed(2)});
      console.log(id,"passed",results.at(-1).minimumContrast);
    } catch(error){
      await shot("failure").catch(()=>{});
      console.error(id,error.message.replace(/#unlock=\S+/g,"#unlock").slice(0,240));
      process.exitCode=1;
    } finally {await page.close();}
  }
} finally {
  server.kill();
  await browser?.close();
  await writeFile(join(output,"results.json"),JSON.stringify(results,null,2));
}
