import assert from "node:assert/strict";

// Exercise the same one-line card on the web and in the Windows package.
export async function checkCardDrag(page, card) {
  const body = card.locator(".node-content.locked");
  const line = body.locator("p").first();
  const text = await line.innerText();
  const settle = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
  const drag = async (x, y, dx, dy) => {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + Math.sign(dx) * 2, y + Math.sign(dy) * 2);
    await page.mouse.move(x + dx, y + dy, { steps: 10 });
    await page.mouse.up();
    await settle();
  };
  const move = async (x, y, dx, dy, label) => {
    const before = await card.boundingBox();
    await drag(x, y, dx, dy);
    const after = await card.boundingBox();
    assert(Math.abs(after.x - before.x - dx) < 4 && Math.abs(after.y - before.y - dy) < 4,
      JSON.stringify({ label, before, after, dx, dy }));
  };
  const a = await line.boundingBox();
  await move(a.x + a.width - 12, a.y + a.height / 2, 45, 18, "line end");
  const b = await body.boundingBox();
  await move(b.x + b.width / 2, b.y + b.height - 16, -32, -12, "below text");
  const t = await line.evaluate(p => {
    const r = document.createRange();
    r.selectNodeContents(p);
    const box = r.getClientRects()[0];
    return { x: box.x, y: box.y + box.height / 2, width: box.width };
  });
  const before = await card.boundingBox();
  await drag(t.x + 1, t.y, t.width - 2, 0);
  assert.equal(await page.evaluate(() => getSelection().toString()), text);
  assert.equal((await card.boundingBox()).x, before.x, "selecting text moved the card");
  await page.evaluate(() => getSelection().removeAllRanges());
  await settle();
  const handle = card.locator(".react-flow__resize-control.line.bottom");
  const h = await handle.boundingBox();
  assert(h, "dragging should select the card");
  await drag(h.x + h.width * .72, h.y + h.height / 2, 0, -b.height);
  const size = await body.evaluate(el => ({
    body: el.offsetHeight, scroll: el.scrollHeight - el.clientHeight,
    visible: el.getBoundingClientRect().height,
    line: el.querySelector("p").getBoundingClientRect().height
  }));
  assert(size.body >= 40 && size.body <= 48 && size.scroll <= 1 && size.visible > size.line, JSON.stringify(size));
  assert.equal(await line.innerText(), text);
  console.log("PASS card whitespace drag, native text selection and one-line resize", size);
}
