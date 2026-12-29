import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const output = path.resolve(root, "../../.tmp/overview-typography");
await mkdir(output, { recursive: true });
const server = await createServer({
  root, configFile: false, cacheDir: path.join(output, "vite-cache"), esbuild: { jsx: "automatic" },
  optimizeDeps: { entries: ["tools/canvas-overview-typography-fixture.tsx"] },
  server: { host: "127.0.0.1", port: 0, watch: null, hmr: false }
});
await server.listen();
const base = "http://127.0.0.1:" + server.httpServer.address().port;
const browser = process.env.OVERVIEW_WEBKIT ? await webkit.launch() : await chromium.launch({ channel: "msedge", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 820 } });
const errors = [];
page.on("pageerror", error => { console.error(error); errors.push(error.message); });
await page.route("**/api/**", route => route.fulfill({ json: { collections: [] } }));
await page.route(base + "/overview", route => route.fulfill({ contentType: "text/html", body:
  '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><div id="root"></div><script type="module" src="/tools/canvas-overview-typography-fixture.tsx"></script>' }));
await page.addInitScript(() => {
  localStorage.setItem("cg.canvas.overview-percent", "100");
  localStorage.setItem("cg.canvas.reading-mode", "false");
});
const card = (id, title, x, y, parentNodeId, width = 340, height = 212) =>
  ({ id, title, x, y, parentNodeId, width, height, content: "测试", type: "note", locked: false });
const nodes = [
  card("p", "设计", 0, 260), card("a", "图像", 440, 0, "p"),
  card("b", "用户研究与交互设计", 440, 260, "p", 288, 184),
  card("c", "Design systems", 440, 520, "p"),
  card("d", "形", 890, 0, "a"), card("e", "色", 890, 260, "a"),
  card("q", "学习路径", 1400, 260), card("f", "观察", 1840, 0, "q"),
  card("g", "模仿", 1840, 260, "q"), card("h", "练习", 1840, 520, "q")
];
const edges = nodes.filter(n => n.parentNodeId).map(n => ({ id: n.id + "-link", source: n.parentNodeId, target: n.id }));
const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
async function show(mode, cards, links = edges) {
  const previous = await page.locator("#root > div").first().elementHandle({ timeout: 500 }).catch(() => null);
  await page.evaluate(args => window.showOverview(...args), [mode, cards, links]);
  if (previous) {
    await page.waitForFunction(el => !el.isConnected, previous);
    await previous.dispose();
  }
  if (mode === "editor") {
    await page.locator(".react-flow__controls-fitview").click();
    await page.waitForTimeout(400);
  }
  await page.waitForFunction(count => [...document.querySelectorAll(".canvas-overview-title")]
    .filter(el => el.offsetWidth && el.style.getPropertyValue("--overview-font-size")).length === count, cards.length, { timeout: 10000 });
  await settle();
}
const snapshot = () => page.evaluate(() => [...document.querySelectorAll(".canvas-overview-title")].filter(el => el.offsetWidth).map(el => {
  const text = el.querySelector("span"), range = document.createRange(), rect = el.getBoundingClientRect();
  range.selectNodeContents(text);
  const fits = text.scrollHeight <= text.clientHeight && text.scrollWidth <= text.clientWidth &&
    [...range.getClientRects()].every(line => line.left >= rect.left - 1 && line.right <= rect.right + 1 &&
      line.top >= rect.top - 1 && line.bottom <= rect.bottom + 1);
  return { title: text.textContent, size: parseFloat(getComputedStyle(text).fontSize), fits,
    width: el.clientWidth, height: el.clientHeight };
}));
function check(items) {
  assert.deepEqual(items.filter(item => !item.fits), []);
  const size = id => items.find(item => item.title === nodes.find(n => n.id === id).title)?.size;
  assert(size("a") > 0 && size("a") === size("b") && size("b") === size("c"), JSON.stringify(items));
  assert(size("a") < size("d") && size("d") === size("e"), JSON.stringify(items));
  assert(size("a") < size("f") && size("f") === size("g") && size("g") === size("h"), JSON.stringify(items));
  assert(size("p") > size("a"));
}
try {
  await page.goto(base + "/overview");
  await page.waitForFunction(() => window.showOverview);
  const families = await page.evaluate(() => Object.fromEntries(window.overviewFamilies(
    [{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }, { id: "e", parentNodeId: "a" }, { id: "f", parentNodeId: "missing" }],
    [{ source: "a", target: "c" }, { source: "b", target: "c" }, { source: "a", target: "d", directed: false },
     { source: "b", target: "e" }, { source: "e", target: "a" }])) );
  assert.deepEqual(families, { a: "single:a", b: "single:b", c: "single:c", d: "single:d", e: "parent:a", f: "single:f" });
  for (const mode of ["editor", "map", "preview"]) {
    await show(mode, mode === "preview" ? nodes.map(({ parentNodeId, ...node }) => node) : nodes);
    const items = await snapshot();
    console.log(mode, JSON.stringify(items));
    check(items);
    await page.screenshot({ path: path.join(output, mode + ".png") });
    if (mode === "preview") continue;
    if (mode === "editor") {
      const positions = () => page.locator(".react-flow__node").evaluateAll(els =>
        els.map(el => [el.style.transform, el.offsetWidth, el.offsetHeight]));
      const before = await positions();
      const transform = () => page.locator(".react-flow__viewport").evaluate(el => el.style.transform);
      const zoom = await transform();
      await page.mouse.move(910, 515);
      await page.mouse.wheel(0, 130);
      await page.waitForFunction(previous => document.querySelector(".react-flow__viewport").style.transform !== previous, zoom);
      await page.mouse.down({ button: "middle" });
      await page.mouse.move(950, 495, { steps: 5 });
      await page.mouse.up({ button: "middle" });
      await settle();
      assert.deepEqual(await positions(), before);
      assert.deepEqual(await snapshot(), items);
    }
    const face = page.locator(".canvas-overview-title[title='用户研究与交互设计']:visible");
    await face.evaluate(el => { el.style.width = "116px"; el.style.height = "76px"; });
    await settle();
    const smaller = await snapshot();
    check(smaller);
    assert(smaller.find(i => i.title === "图像").size < items.find(i => i.title === "图像").size);
    await face.evaluate(el => { el.style.width = ""; el.style.height = ""; });
    await settle();
    assert.deepEqual(await snapshot(), items);
  }
  const concise = nodes.map(node => node.id !== "b" ? node : { ...node, media: [{
    id: "presentation", kind: "file", title: "画布显示", url: "", slot: "bottom",
    canvasPresentation: { version: 1, concise: { active: true, sourceNodeId: "p", summary: "交互",
      content: node.content, x: node.x, y: node.y, width: 240, height: 92 } }
  }] });
  await show("editor", concise);
  assert.equal(await page.locator(".canvas-concise-card").count(), 1);
  check(await snapshot());
  const difficult = [card("root", "标题", 0, 0), card("empty", "   ", 450, 0, "root"),
    { ...card("short", "要点", 450, 285, "root"), collapsed: true },
    card("long", "中英混排与换行 Typography 1234567890 👩‍🔬 ".repeat(5).trim(), 450, 400, "root", 185, 84)];
  await show("map", difficult, []);
  const dense = await snapshot();
  console.log("fallback", JSON.stringify(dense));
  assert(dense.some(item => item.title === "未命名卡片"));
  assert(dense.every(item => item.fits) && dense[1].size < 24 && dense[1].size === dense[2].size && dense[2].size === dense[3].size);
  const delayed = await page.addStyleTag({ content:
    '.canvas-overview-title > span { font-family: LateTestFont, Arial, sans-serif !important }' });
  await show("map", [card("root", "字体", 0, 0), card("long", "i".repeat(21), 450, 0, "root"),
    card("short", "Short", 450, 300, "root")], []);
  const beforeFont = await snapshot();
  await page.evaluate(async () => {
    const font = new FontFace("LateTestFont", 'local("Courier New"), local("Liberation Mono"), local("DejaVu Sans Mono")', { weight: "700" });
    document.fonts.add(font);
    await font.load();
    await document.fonts.ready;
  });
  await settle();
  const afterFont = await snapshot();
  assert(afterFont.every(item => item.fits));
  assert.equal(afterFont[1].size, afterFont[2].size);
  assert(afterFont[1].size < beforeFont[1].size, "a wider font must shrink both siblings");
  await delayed.evaluate(style => style.remove());
  // Match the two 268 x 190 title faces in the mentoring example. styles.css
  // shortens global transitions in reduced-motion mode. Fonts must stay instant.
  await page.setViewportSize({ width: 390, height: 752 });
  const mentoring = [card("A", "A · 导师", 0, 0, undefined, 272, 194),
    card("B", "B · 学生", 360, 0, undefined, 272, 194)];
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await show("map", mentoring, []);
  const standard = await snapshot();
  assert(standard.every(item => item.size >= 24 && item.fits));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await show("map", mentoring, []);
  const reduced = await snapshot();
  assert.deepEqual(reduced, standard);
  console.log("reduced motion", JSON.stringify(reduced));
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await show("editor", nodes);
  check(await snapshot());
  await page.screenshot({ path: path.join(output, "mobile.png") });
  const many = [...nodes, ...Array.from({ length: 90 }, (_, i) =>
    card("extra-" + i, "节点 " + (i + 1), i % 10 * 380, 800 + Math.floor(i / 10) * 260))];
  await show("editor", many);
  assert(await page.locator("[data-canvas-node-overview]").count());
  const lightweight = await snapshot();
  check(lightweight);
  await page.screenshot({ path: path.join(output, "mobile-lightweight.png") });
  await page.getByRole("button", { name: "覆字", exact: true }).click();
  await page.locator('.react-flow[data-overview="reading"]').waitFor();
  await settle();
  const placeholders = page.locator("[data-canvas-node-overview] .canvas-overview-title");
  assert(await placeholders.evaluateAll(titles => titles.length > 0 && titles.every(el =>
    el.clientWidth > 0 && getComputedStyle(el).visibility === "hidden" && getComputedStyle(el).pointerEvents === "none")));
  assert.equal(await page.locator(".canvas-overview-title:visible").count(), 0);
  await page.getByRole("switch", { name: "自动覆字", exact: true }).click();
  await page.locator('.react-flow[data-overview="full"]').waitFor();
  await settle();
  assert.deepEqual(await snapshot(), lightweight);
  assert.deepEqual(errors, []);
  console.log("PASS sibling typography, distinct generations and roots, resize, fallback, narrow viewport and previews");
} finally {
  await browser.close();
  await server.close();
}
