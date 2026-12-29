import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = path.resolve(process.env.OVERVIEW_FADE_OUTPUT || path.join(root, "../../.tmp/overview-fade"));
await mkdir(output, { recursive: true });
const server = await createServer({
  root, configFile: false, cacheDir: path.join(root, "../../.tmp/overview-fade-cache"), esbuild: { jsx: "automatic" },
  optimizeDeps: { entries: ["tools/canvas-overview-typography-fixture.tsx"] },
  server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }
});
await server.listen();
const base = "http://127.0.0.1:" + server.httpServer.address().port;
const browser = await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1050, height: 840 }, deviceScaleFactor: 2 });
const errors = [], samples = [];
let expanded;
page.setDefaultTimeout(8000);
const full = Number(process.env.OVERVIEW_FULL || 30);
const collapsed = process.env.OVERVIEW_COLLAPSED === "1";
page.on("pageerror", error => errors.push(error.message));
await page.route("**/api/**", route => route.fulfill({ json: { collections: [] } }));
await page.route(base + "/overview", route => route.fulfill({ contentType: "text/html", body:
  '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><div id="root"></div><script type="module" src="/tools/canvas-overview-typography-fixture.tsx"></script>' }));
await page.addInitScript(full => {
  localStorage.setItem("cg.canvas.overview-percent", String(full));
  localStorage.setItem("cg.canvas.reading-mode", "false");
}, full);
const cards = [
  ["a", "A · 导师", "我在第一次会面时，会先问学生想弄明白什么，再请他挑一个最近遇到的实际问题。第二次见面时，我们一起回看当初的想法，哪些判断发生了变化，哪些问题还需要继续查证。"],
  ["b", "B · 学生", "我会把每次实验的步骤和疑问分别记在笔记里，等下一次讨论时，先用自己的话把思路从头到尾讲一遍。遇到新的证据时，就在相应位置写下它改变了哪个判断。"]
].map(([id, title, text], i) => ({ id, title, content: text.repeat(8), type: "note",
  x: i * 525, y: 0, width: 380, height: Number(process.env.OVERVIEW_HEIGHT || 270), collapsed, locked: true }));
const zoom = () => page.locator(".react-flow__viewport").evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a);
const wheel = async delta => {
  const box = await page.locator(".react-flow").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, delta);
  await page.waitForTimeout(210);
};
try {
  await page.goto(base + "/overview");
  await page.waitForFunction(() => typeof window.showOverview === "function");
  await page.evaluate(cards => window.showOverview("editor", cards, []), cards);
  await page.locator(".react-flow__controls-fitview").click();
  await page.waitForTimeout(600);
  const start = await zoom();
  await wheel(160);
  const ratio = await zoom() / start;
  assert(ratio > 0 && ratio < 1, "The wheel must change the real canvas zoom");
  const setZoom = async target => {
    const delta = Math.round(160 * Math.log(target / await zoom()) / Math.log(ratio));
    if (delta) await wheel(delta);
    assert(Math.abs(await zoom() - target) < .003, "wheel reached " + target);
  };
  const discrete = await page.evaluate(() => CSS.supports("opacity", "round(down, .5, 1)"));
  for (const offset of [11, 9, 8.5, 8, ...(collapsed ? [7.8, 7.75, 7.7, 7.6, 7.55, 7.5] : []), 7, 6, 5, 4, 2, -1, 5, 11]) {
    const percent = full + offset;
    await setZoom(percent / 100);
    const frame = await page.evaluate(() => {
      const surface = document.querySelector(".react-flow");
      const card = surface.querySelector(".canvas-node-card");
      const mask = card.querySelector(".canvas-overview-title");
      const label = mask.querySelector("span");
      const body = card.querySelector(".node-card-body");
      const heading = card.querySelector(".annotation-title-wrap") || card.querySelector("header");
      const boxes = [...surface.querySelectorAll(".canvas-node-card")].map(n => n.getBoundingClientRect());
      const x = Math.floor(Math.min(...boxes.map(b => b.left))) - 8;
      const y = Math.floor(Math.min(...boxes.map(b => b.top))) - 8;
      const clip = { x, y, width: Math.ceil(Math.max(...boxes.map(b => b.right))) - x + 8, height: Math.ceil(Math.max(...boxes.map(b => b.bottom))) - y + 8 };
      const scale = element => new DOMMatrix(getComputedStyle(element).transform);
      const a = scale(mask), b = scale(label);
      return { mode: surface.dataset.overview, clip, scaleX: a.a * b.a, scaleY: a.d * b.d,
        font: parseFloat(getComputedStyle(label).fontSize),
        alpha: Number(getComputedStyle(surface).getPropertyValue("--canvas-title-opacity")),
        mask: getComputedStyle(mask).display === "none" ? 0 : Number(getComputedStyle(mask).opacity),
        ink: Number(getComputedStyle(label).opacity), body: body ? Number(getComputedStyle(body).opacity) : 0,
        heading: Number(getComputedStyle(heading).opacity),
        hit: getComputedStyle(mask).pointerEvents, width: card.offsetWidth, height: card.offsetHeight };
    });
    samples.push({ percent, ...frame });
    assert.equal(frame.mode, offset > 10 ? "reading" : offset < 0 ? "full" : "fading");
    assert.equal(frame.width, samples[0].width);
    assert.equal(frame.height, samples[0].height);
    if (frame.mode !== "reading") {
      assert.equal(frame.hit, frame.mode === "full" ? "auto" : "none");
      assert.ok(Math.abs(frame.scaleX - frame.scaleY) < .001, "Never stretch the lettering");
      if (collapsed) {
        assert.ok(frame.heading + frame.mask * frame.ink > .8, "A collapsed card has no body to fall back on");
        if (frame.mode === "fading") {
          if (discrete) {
            assert.equal(frame.mask, Number(frame.alpha >= .15), "Wait for room before handing off the header");
            assert.equal(frame.heading, 1 - frame.mask, "Exactly one collapsed title is visible");
          }
          if (offset >= 8) assert.equal(frame.mask, 0, "The original header remains intact");
          if (offset <= 7.5) assert.equal(frame.heading, 0, "The expanding title must not bisect a visible header");
        }
      } else {
        if (frame.ink > 0) {
          assert.equal(frame.mask, 1, "The title has a solid background whenever visible");
          if (frame.mode === "fading") assert.equal(frame.heading, 0, "Never show both headings");
        }
        assert.ok(frame.body > .3 || frame.ink > .65, "No empty intermediate card");
      }
      if (offset === 5) {
        assert.ok(Math.abs(frame.alpha - .5) < .04);
        assert.ok(frame.scaleY > .99 && frame.ink > .8 && frame.body === 0);
      }
    }
    await page.screenshot({ path: path.join(output, percent + ".png"), clip: frame.clip });
  }
  assert.equal(new Set(samples.filter(x => x.mode !== "reading").map(x => x.font)).size, 1,
    "The transition must not trigger font fitting at each zoom");
  await setZoom((full + 5) / 100);
  if (collapsed) {
    await page.keyboard.press("Tab");
    const expand = page.locator(".canvas-node-card header [aria-label='展开卡片']").first();
    await expand.focus();
    const focused = page.locator(".canvas-node-card:focus-within").first();
    assert.equal(await focused.locator(".canvas-overview-title").isVisible(), false);
    assert.equal(await focused.locator("header").evaluate(el => getComputedStyle(el).opacity), "1");
    await page.keyboard.press("Enter");
    await page.locator(".canvas-node-card input.node-title-input").first().waitFor();
    await page.evaluate(() => document.activeElement?.blur());
    const foldedFont = samples.find(s => s.percent === full + 5).font;
    await page.waitForFunction(folded => {
      const label = document.querySelector(".canvas-node-card:not(.is-collapsed) .canvas-overview-title span");
      return label && parseFloat(getComputedStyle(label).fontSize) > folded;
    }, foldedFont);
    const card = page.locator(".canvas-node-card:not(.is-collapsed)").first();
    expanded = await card.evaluate(el => ({
      height: el.offsetHeight,
      font: parseFloat(getComputedStyle(el.querySelector(".canvas-overview-title span")).fontSize),
      collapsedStyle: getComputedStyle(el).getPropertyValue("--collapsed-handoff")
    }));
    assert.equal(expanded.collapsedStyle, "");
    assert.ok(expanded.height > samples[0].height);
    await card.screenshot({ path: path.join(output, "expanded.png") });
  }
  const input = page.locator(".canvas-node-card input.node-title-input").first();
  await input.click();
  await page.waitForFunction(() => document.activeElement?.matches('.canvas-title-format :is(input,[contenteditable="true"]):focus-visible'));
  const editor = page.locator(".canvas-node-card:focus-within").first();
  assert.equal(await editor.locator(".canvas-overview-title").isVisible(), false);
  assert.equal(await editor.locator(".node-card-body").evaluate(el => getComputedStyle(el).opacity), "1");
  assert.deepEqual(errors, []);
  console.log(JSON.stringify(samples));
} catch (error) {
  await page.screenshot({ path: path.join(output, "failure.png") });
  console.error(errors, await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 300)));
  throw error;
} finally {
  await writeFile(path.join(output, "result.json"), JSON.stringify({ samples, errors, expanded }, null, 2));
  await browser.close();
  await server.close();
}
