// Exercise the installed application on a disposable Windows guest only.
const assert = require("node:assert/strict");
const {spawnSync} = require("node:child_process");
const {readFileSync} = require("node:fs");
const {chromium} = require("./playwright-core");
const {join} = require("node:path");

async function main() {
  const [mode, first, ...paths] = process.argv.slice(2);
  assert.equal(mode, "webview");
  const browser = await chromium.connectOverCDP("http://127.0.0.1:" + first);
  try {
    const context = browser.contexts()[0];
    const page = context.pages()[0] ?? await context.waitForEvent("page");
    page.setDefaultTimeout(16000);
    const title = page.locator('[data-id="A"] input.node-title-input:visible');
    const name = page.locator(".cg-file-name strong:visible");
    const active = async file => {
      const base = require("node:path").basename(file);
      await page.waitForFunction(base => document.title.includes(base), base);
      await title.waitFor();
      assert.equal(await name.textContent(), base);
    };
    const open = async file => {
      const response = page.waitForResponse(r => r.url().includes("/cgraph/") && r.url().includes("pending"));
      const second = spawnSync(process.env.TEST_PY, [join(__dirname, "guest.py"), "--open", file],
        {windowsHide: true, timeout: 15000});
      assert.equal(second.status, 0, second.stderr?.toString());
      assert((await response).ok());
      await active(file);
      assert.equal(context.pages().length, 1);
    };
    await active(paths[0]);
    assert(await page.evaluate(() => !!window.chrome?.webview));
    for (const [i, file] of paths.entries()) {
      if (i) await open(file);
      const draft = "已修改 · " + (i === 0 ? "图文档" : "活图");
      const original = readFileSync(file);
      await title.fill(draft);
      await page.keyboard.press("Tab");
      await page.waitForFunction(() => document.title.startsWith("*"));
      await open(file);
      assert.deepEqual(readFileSync(file), original);
      assert.equal(await title.inputValue(), draft);
      assert((await page.title()).startsWith("*"));
      await page.screenshot({path: "editor-" + i + ".png"});
      const saved = page.waitForResponse(r =>
        r.request().method() === "PUT" && r.url().includes("/cgraph/files/"));
      await page.keyboard.press("Control+s");
      assert((await saved).ok());
      await page.waitForFunction(() => !document.title.startsWith("*"));
      assert(!readFileSync(file).equals(original));
      console.log("saved", i, mode);
    }
    await open(paths[0]);
    assert.equal(await title.inputValue(), "已修改 · 图文档");
  } finally {
    await browser.close();
  }
}
main().catch(e => {
  console.error(String(e.stack).replace(/#unlock=[^ \n"]*/g, "#..."));
  process.exitCode = 1;
});
