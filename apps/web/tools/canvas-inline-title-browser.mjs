import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { chromium, webkit } from "playwright";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const engine = process.env.INLINE_WEBKIT ? "webkit" : "chromium";
const output = path.resolve(root, "../../.tmp/inline-title-" + engine);
await mkdir(output, { recursive: true });
process.env.CO_GROWTH_ENV_PROFILE = "local-test";
process.env.CO_GROWTH_LOCAL_WEB_PORT = "0";
const server = await createServer({
  root, cacheDir: path.join(output, "vite-cache"), optimizeDeps: { entries: ["tools/canvas-inline-title-fixture.html"] },
  server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }
});
await server.listen();
const base = "http://127.0.0.1:" + server.httpServer.address().port;
const body = "正文第一行保持清晰。\n\nThe body is separate.";
const long = "如何从用户访谈中发现尚未解决的困难，再把观察到的现象变成能验证的交互设计方案";
const results = [], errors = [];
let browser;
try {
  browser = engine === "webkit" ? await webkit.launch() : await chromium.launch({
    channel: process.env.PLAYWRIGHT_CHANNEL || (process.platform === "win32" ? "msedge" : undefined)
  });
  const page = await browser.newPage({ locale: "zh-CN", viewport: { width: 1360, height: 820 }, reducedMotion: "reduce" });
  page.on("pageerror", err => { console.error("BROWSER ERROR",err.stack); errors.push(err.message); });
  page.setDefaultTimeout(10000);
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== base) return route.abort();
    return url.pathname.startsWith("/api/") ? route.fulfill({ json: { collections: [], connections: [] } }) : route.continue();
  });
  const card = page.locator('.react-flow__node[data-id="inline-title"]');
  const field = card.locator("input.node-title-input");
  const editor = card.locator(".node-title-input[contenteditable=true]");
  async function inspect(label) {
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const metrics = await card.evaluate(node => {
      const title = node.querySelector(".node-title-input,.canvas-formatted-title");
      const box = title.getBoundingClientRect();
      const content = node.querySelector(".node-main-content");
      const style = getComputedStyle(title);
      const selection = getSelection();
      const range = document.createRange();
      range.selectNodeContents(title);
      const textRects = Array.from(range.getClientRects()).map(r=>[r.left,r.top,r.right,r.bottom]);
      const caret = selection.rangeCount && title.contains(selection.focusNode) ? selection.getRangeAt(0).getBoundingClientRect() : null;
      return { zoom:new DOMMatrix(getComputedStyle(document.querySelector(".react-flow__viewport")).transform).a,
        title: title.value ?? title.textContent, white: style.whiteSpace, overflow: style.overflow,
        scroll: [title.scrollWidth, title.clientWidth, title.scrollLeft, title.scrollHeight, title.clientHeight, title.scrollTop],
        caret: caret && [caret.left, caret.top, caret.right, caret.bottom],
        box: [box.left, box.top, box.right, box.bottom], bodyY: content.getBoundingClientRect().top,
        body: content.textContent, active: document.activeElement===title, textRects };
    });
    results.push({ label, ...metrics });
    console.log(label, JSON.stringify({white:metrics.white, overflow:metrics.overflow, scroll:metrics.scroll, box:metrics.box,
      caret:metrics.caret, bodyY:metrics.bodyY, zoom:metrics.zoom}));
    const b = await card.boundingBox();
    await page.screenshot({path:path.join(output,label+".png"),clip:{x:b.x-4,y:b.y-4,width:b.width+8,height:Math.min(b.height+8,360)}});
    await writeFile(path.join(output, "results.json"), JSON.stringify(results,null,2));
    return metrics;
  }
  const focus = async () => {
    await field.click();
    await editor.waitFor();
    await page.waitForFunction(() => document.activeElement?.matches(".node-title-input[contenteditable=true]"));
    await page.keyboard.press("Control+a");
  };
  async function paste(text) {
    const handled = await editor.evaluate((el,text)=>{
      const clipboardData = new DataTransfer();
      clipboardData.setData("text/plain",text);
      return !el.dispatchEvent(new ClipboardEvent("paste",{bubbles:true,cancelable:true,clipboardData}));
    },text);
    assert(handled,"The rich title editor must handle the paste event");
  }
  for (const [scale,width] of [[.52,292],[1,292],[1.5,292],[1,180]]) {
    const id = Math.round(scale*100)+"-"+width;
    await page.goto(base+"/tools/canvas-inline-title-fixture.html");
    await page.waitForFunction(() => window.openTitleTest);
    await page.evaluate(data => window.openTitleTest(data), { scale, width, body });
    await field.waitFor();
    await page.evaluate(()=>document.fonts.ready);
    const before = await inspect(id+"-before");
    const checkTitle = m => {
      const [width, innerWidth, left, height, innerHeight] = m.scroll;
      assert(m.active, "Title retained focus");
      assert.equal(m.body, before.body);
      assert(Math.abs(m.bodyY - before.bodyY) <= 1.5, "Body stayed in place");
      assert(m.box[3] < m.bodyY, "Title box is above the body");
      assert(width > innerWidth && height <= innerHeight + 1, "A long title uses one horizontal line");
      assert(m.overflow !== "visible" && m.overflow !== "clip", "Offscreen text is clipped but can scroll");
      assert(m.textRects.every(r => r[3] < m.bodyY), "No glyph overlaps the body");
      assert(m.caret && m.caret[3] > m.caret[1], "A visible caret is present");
      assert(m.caret[0] >= m.box[0] - 1 && m.caret[2] <= m.box[2] + 1 && m.caret[3] < m.bodyY,
        "The caret followed the selection inside the title");
      return left;
    };
    assert.ok(Math.abs(before.zoom-scale)<.01);
    await focus();
    await page.keyboard.type("UX ", { delay: 12 });
    await page.keyboard.insertText("LongTitleWithoutAnySpaces".repeat(2));
    await page.keyboard.insertText(long);
    const typed = await inspect(id+"-typed");
    assert(checkTitle(typed) > 0);
    await page.keyboard.press("Control+a");
    await paste(long);
    const pasted = await inspect(id+"-pasted");
    assert(checkTitle(pasted) > 0);
    await editor.press("Home");
    const start = await inspect(id+"-home");
    assert(checkTitle(start) < pasted.scroll[2]);
    await editor.press("End");
    assert(checkTitle(await inspect(id+"-end")) > start.scroll[2]);
    await editor.press("Enter");
    await field.waitFor();
    const after = await inspect(id+"-blur");
    assert.equal(after.title,long);
    assert.equal(after.body,before.body);
    assert.equal(pasted.title,long);
    assert(typed.title.endsWith(long));
    await focus();
    await page.keyboard.press("Control+b");
    await editor.press("Enter");
    await card.locator(".canvas-formatted-title strong").waitFor();
    const bold = await inspect(id+"-bold");
    assert.equal(bold.title, long);
    assert(bold.box[3] <= bold.bodyY && bold.body === before.body);
    if (width === 292 && scale === 1) {
      await page.locator(".react-flow").focus();
      await page.keyboard.press("Control+s");
      await page.waitForFunction(title => window.saved?.nodes?.some(n => n.title === title), long);
      const saved = await page.evaluate(() => window.saved.nodes.find(n => n.id === "inline-title"));
      assert.deepEqual([saved.title, saved.content, saved.x, saved.y], [long, body, 0, 0]);
      await card.getByRole("button", { name: "全屏查看", exact: true }).click();
      const reader = page.locator(".canvas-reading-dialog");
      const heading = reader.locator(".card-reader-heading .canvas-formatted-title");
      assert.equal(await heading.locator("strong").innerText(), long);
      assert(await heading.evaluate(el => parseFloat(getComputedStyle(el).fontSize) >= 24));
      await reader.getByRole("button", { name: "关闭全屏查看" }).click();
      await card.locator(".canvas-formatted-title").click();
      await editor.waitFor();
      await page.keyboard.press("Control+a");
      await page.keyboard.insertText("替换后的标题");
      await editor.press("Enter");
      assert.equal(await card.locator(".canvas-formatted-title strong").innerText(), "替换后的标题");
    }
    assert.deepEqual(errors,[]);
  }
  console.log("PASS "+engine);
} catch (error) {
  const page = browser?.contexts()[0]?.pages()[0];
  if (page) await page.screenshot({path:path.join(output,"failure.png")}).catch(()=>{});
  throw error;
} finally {
  await browser?.close();
  await server.close();
}
