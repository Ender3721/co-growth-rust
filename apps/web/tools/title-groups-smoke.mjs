// Run against a packaged app via CG_DESKTOP_CLIENT or a local debug build.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../../../", import.meta.url));
const output = join(root, ".tmp", "title-groups");
await mkdir(output, { recursive: true });
const data = await mkdtemp(join(output, "case-"));
const filename = "title-groups.zh-CN.cgraph";
const file = join(data, filename);
const original = await readFile(join(root, "examples", filename));
await writeFile(file, original);
const env = { ...process.env, CO_GROWTH_PORT: "0", CO_GROWTH_NO_OPEN: "1", CO_GROWTH_DATA: data };
const exe = process.env.CG_DESKTOP_CLIENT || join(root, "target", "debug", "co-growth-local.exe");
if (process.env.CG_DESKTOP_CLIENT) delete env.CO_GROWTH_WEB;
else env.CO_GROWTH_WEB = join(root, "apps/web/dist");
const browser = await chromium.launch({ headless: true, ...(process.platform === "win32" ? { channel: "msedge" } : {}) });
const page = await browser.newPage({ viewport: { width: 1350, height: 800 }, locale: "zh-CN", reducedMotion: "reduce" });
page.setDefaultTimeout(16000);
const errors = [];
page.on("pageerror", error => errors.push(error.message));
await page.route(/^https?:\/\//, route => {
  if (new URL(route.request().url()).hostname === "127.0.0.1") return route.continue();
  errors.push("Unexpected external request");
  return route.abort();
});
const shot = name => page.screenshot({ path: join(output, name + ".png") });
const zoom = () => page.locator(".react-flow__viewport").evaluate(el => new DOMMatrix(getComputedStyle(el).transform).a);
async function wheel(delta) {
  const box = await page.locator(".react-flow").boundingBox();
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, delta);
  await page.waitForTimeout(370);
}
async function readSizes() {
  const titles = page.locator(".canvas-overview-title:visible");
  await page.waitForFunction(() => [...document.querySelectorAll(".canvas-overview-title")]
    .filter(el => el.offsetWidth && el.style.getPropertyValue("--overview-font-size")).length === 8);
  await page.evaluate(() => document.fonts.ready.then(() => true));
  const labels = await titles.evaluateAll(els => els.map(el => {
    const text = el.querySelector("span");
    return {
      id: el.closest("[data-id]").dataset.id,
      size: parseFloat(getComputedStyle(text).fontSize),
      fits: text.scrollWidth <= text.clientWidth && text.scrollHeight <= text.clientHeight
    };
  }));
  assert.equal(labels.length, 8);
  assert(labels.every(l => l.size > 0 && l.fits));
  const sizes = Object.fromEntries(labels.map(l => [l.id, l.size]));
  assert.equal(sizes.image, sizes.research);
  assert.equal(sizes.image, sizes.system);
  assert.equal(sizes.watch, sizes.model);
  assert.equal(sizes.watch, sizes.practice);
  assert(sizes.image < sizes.watch);
  return sizes;
}
const child = spawn(exe, [file], { cwd: data, env, windowsHide: true, stdio: ["ignore", "pipe", "inherit"] });
try {
  let target, buffer = "";
  for await (const chunk of child.stdout.iterator({ destroyOnReturn: false })) {
    buffer += chunk;
    target = buffer.match(/http:\/\/127\.0\.0\.1:\d+\/#unlock=[0-9a-f-]{72}/)?.[0];
    if (target) break;
  }
  assert(target);
  await page.goto(target);
  const title = page.locator('[data-id="research"] input.node-title-input');
  await title.waitFor({ state: "attached" });
  await page.waitForTimeout(850);
  const start = await zoom();
  await wheel(160);
  const ratio = await zoom() / start;
  assert(ratio > 0 && ratio < 1);
  async function scale(target) {
    const delta = Math.round(160 * Math.log(target / await zoom()) / Math.log(ratio));
    if (delta) await wheel(delta);
    assert(Math.abs(await zoom() - target) < .006);
  }
  await scale(.29);
  const before = await readSizes();
  await shot("sample");
  await scale(.35);
  await shot("fade");
  await scale(.52);
  const originalTitle = await title.inputValue();
  async function edit(text) {
    await title.click();
    const editor = page.locator('[data-id="research"] .node-title-input[contenteditable=true]');
    await editor.waitFor();
    await page.waitForFunction(() => document.activeElement?.matches('.node-title-input[contenteditable=true]'));
    await page.keyboard.press("Control+a");
    await page.keyboard.insertText(text);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert(await editor.evaluate(el => {
      const style = getComputedStyle(el);
      return style.overflowY !== "visible" && el.scrollHeight <= el.clientHeight + 2;
    }), "The live title must stay in its own row");
    await page.mouse.click(656, 285);
    await page.waitForFunction(value => document.querySelector('[data-id="research"] input.node-title-input')?.value === value, text);
    await scale(.29);
    return readSizes();
  }
  const edited = await edit("如何从用户访谈中发现尚未解决的困难，再把观察到的现象变成能验证的交互设计方案");
  await shot("edited");
  assert(edited.research < before.research);
  for (const id of ["design", "watch", "model", "practice", "learning"]) assert.equal(edited[id], before[id]);
  await scale(.52);
  assert.deepEqual(await edit(originalTitle), before);
  assert.deepEqual(await readFile(file), original);
  assert.deepEqual(errors, []);
  console.log("PASS grouped titles before, after and restored", before.image, edited.image, before.image, "independent group", before.watch);
} catch (e) {
  await shot("failed");
  throw e;
} finally {
  await browser.close();
  if (child.exitCode === null) {
    const closed = once(child, "exit");
    child.kill();
    await closed;
  }
}
