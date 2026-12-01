import assert from "node:assert/strict";
import { before, after, beforeEach, afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";
import { webkit } from "playwright-core";

const base = "http://127.0.0.1/javascript-studio/";
const prefix = "pursuing.cinema.v1.";
const sign = 'sign.textContent = "海风";';
const samples = {
  lightSign: sign,
  showTitle: "label.textContent = show.title;",
  clock: 'return [Math.floor(minutes / 60), minutes % 60].map(n => String(n).padStart(2, "0")).join(":");',
  listShows: "for (const show of shows) menu.add(new Option(show.title, show.id));",
  onShowChange: 'menu.onchange = () => choose(menu.value);',
  totalPrice: "return unitPrice * count;",
  seatCount: "return Math.min(4, Math.max(1, Math.floor(Number(value)) || 1));",
  onIssue: "button.onclick = issue;",
  makeTicket: "return {title: show.title, count, total: totalPrice(show.price, count), time: clock(show.start)};",
  appendTicket: 'const row = document.createElement("li"); row.textContent = ticket.title + " " + ticket.time + " " + ticket.count + " 张 ¥" + ticket.total; list.append(row);',
  saveTickets: 'storage.setItem("tickets", JSON.stringify(tickets));',
  restoreTickets: 'try { const list = JSON.parse(storage.getItem("tickets")); if (Array.isArray(list)) return list; } catch {} return [];'
};

let browser, context, page;
before(async () => { browser = await webkit.launch({headless: true}); });
after(async () => { await browser?.close(); });
beforeEach(async () => {
  context = await browser.newContext();
  context.setDefaultTimeout(5000);
  await context.route(base + "**", async route => {
    const name = new URL(route.request().url()).pathname.split("/").pop() || "index.html";
    const path = fileURLToPath(new URL("../" + name, import.meta.url));
    await route.fulfill({path});
  });
  page = await context.newPage();
  await page.goto(base);
  await page.locator("#run:enabled").waitFor();
});
afterEach(async () => { await context.close(); });

async function resume(stage, wallet = []) {
  await page.evaluate(({prefix, samples, stage, wallet}) => {
    for (const [name, body] of Object.entries(samples)) localStorage.setItem(prefix + "passed." + name, body);
    localStorage.setItem(prefix + "current", String(stage - 1));
    localStorage.setItem(prefix + "wallet", JSON.stringify(wallet));
  }, {prefix, samples, stage, wallet});
  await page.reload();
  await page.locator("#run:enabled").waitFor();
}

test("a failed draft write preserves completed lessons and allows editing in memory", async () => {
  await resume(10);
  await page.evaluate(() => {
    Storage.prototype.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
  });
  const editor = page.locator("#source");
  await editor.fill("// 未完成");
  assert.equal(await page.locator("#progress").getAttribute("value"), "12");
  await page.selectOption("#chapters", "0");
  assert.equal(await editor.inputValue(), sign);
  await page.selectOption("#chapters", "9");
  assert.equal(await editor.inputValue(), "// 未完成");
  await page.selectOption("#chapters", "7");
  const [workbook] = await Promise.all([
    context.waitForEvent("page"),
    page.getByRole("link", {name: /做散场投票牌/}).click()
  ]);
  await workbook.getByRole("heading", {name: "散场投票牌"}).waitFor();
  assert.equal(await workbook.locator("#resume-course").isVisible(), false);
  await workbook.close();
  await page.locator("#next").click();
  assert.equal(await page.locator("#chapters").inputValue(), "8");
  await page.selectOption("#chapters", "9");
  assert.equal(await editor.inputValue(), "// 未完成");
});

test("a stale tab can recover the newer draft without approving stale code", async () => {
  await page.locator("#source").fill(sign);
  const other = await context.newPage();
  await other.goto(base);
  await other.locator("#run:enabled").waitFor();
  const revised = 'sign.textContent = "早场";';
  await other.locator("#source").fill(revised);
  await page.locator("#load-draft").waitFor();
  await page.locator("#run").click();
  assert.equal(await page.locator("#progress").getAttribute("value"), "0");
  assert.equal(await page.locator("#source").inputValue(), sign);
  await page.locator("#load-draft").click();
  assert.equal(await page.locator("#source").inputValue(), revised);
  await page.locator("#run").click();
  await page.locator('#feedback[data-kind="ok"]').waitFor();
  await other.locator("#next").waitFor();
});

test("price updates while typing, and revisiting saving keeps valid earlier tickets", async () => {
  const old = {title: "夜车", time: "20:10", count: 2, total: 62};
  await resume(11, [null, old, {title: "缺少票款"}]);
  const ticket = page.frameLocator("#screen");
  const rows = ticket.locator("#tickets li");
  await rows.first().waitFor();
  assert.equal(await rows.count(), 1);
  await ticket.locator("#quantity").fill("3");
  assert.equal(await ticket.locator("#amount").innerText(), "¥84");
  await ticket.locator("#issue").click();
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key)).at(-1)?.total === 84, prefix + "wallet");
  const saved = await page.evaluate(key => JSON.parse(localStorage.getItem(key)), prefix + "wallet");
  assert.equal(saved.length, 2);
  assert.deepEqual(saved[0], old);
  await page.selectOption("#chapters", "11");
  await ticket.locator("#tickets li").nth(1).waitFor();
  assert.match(await rows.nth(1).innerText(), /84/);
});

test("switching shows cycles through three distinct stills and restores the first", async () => {
  await resume(2);
  await page.setViewportSize({width: 375, height: 760});
  const preview = page.frameLocator("#screen");
  const change = preview.getByRole("button", {name: "换场试试"});
  await change.waitFor();
  const frames = [];
  for (const title of ["末班渡轮", "天台来信", "雨后的街灯", "末班渡轮"]) {
    const ticket = preview.locator(".ticket");
    assert.equal(await preview.locator("#film").innerText(), title);
    // Sample only the photograph so a changed caption cannot hide a blank still.
    const screenshot = await ticket.screenshot();
    const colors = await page.evaluate(async png => {
      const image = new Image();
      image.src = "data:image/png;base64," + png;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = 8;
      canvas.height = 4;
      const ctx = canvas.getContext("2d");
      ctx.drawImage(image, 8, 8, image.width - 16, image.height / 3, 0, 0, 8, 4);
      return Array.from(ctx.getImageData(0, 0, 8, 4).data);
    }, screenshot.toString("base64"));
    frames.push(colors);
    if (frames.length < 4) await change.click();
  }
  const difference = (a, b) => a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;
  for (const [a, b] of [[0,1], [1,2], [2,0]]) assert.ok(difference(frames[a], frames[b]) > 8);
  assert.ok(difference(frames[0], frames[3]) < 3, "returning to the first show restores its still");
});

test("a learner can distinguish a fixed title from a property using their own programme", async () => {
  const editor = page.locator("#source");
  await editor.fill(sign);
  await page.locator("#run").click();
  await page.locator("#next").click();
  const ticket = page.frameLocator("#screen");
  const input = ticket.getByRole("textbox", {name: "片单里的片名"});
  const film = ticket.locator("#film");
  async function tryBody(body, kind) {
    await editor.fill(body);
    await page.locator("#run").click();
    await page.locator('#feedback[data-kind="' + kind + '"]').waitFor();
  }

  assert.ok(await page.locator("#intro").isVisible());
  assert.ok(await page.locator("#exampleCode").isVisible());
  assert.ok(await page.locator("#explanation").isVisible());
  assert.equal(await page.locator("#hint").isVisible(), false);
  await page.locator("#help summary").click();
  assert.ok(await page.locator("#hint").isVisible());
  assert.equal(await page.locator("#answer").isVisible(), false);
  await page.locator("#prediction summary").click();
  assert.ok(await page.locator("#answer").isVisible());
  await tryBody('label.textContent = "末班渡轮";', "error");
  await film.filter({hasText: "末班渡轮"}).waitFor();
  await input.fill("午夜重映");
  assert.equal(await film.innerText(), "末班渡轮");
  assert.equal(await page.locator("#next").isVisible(), false);
  await tryBody('label.textContent = "show.title";', "error");
  assert.match(await page.locator("#feedback").innerText(), /印出了 show.title/);

  await tryBody('label.textContent = show["title"];', "ok");
  await film.filter({hasText: "末班渡轮"}).waitFor();
  await input.fill("午夜重映");
  assert.equal(await film.innerText(), "午夜重映");
  const change = ticket.getByRole("button", {name: "换场试试"});
  for (const title of ["天台来信", "雨后的街灯", "午夜重映"]) {
    await change.click();
    assert.equal(await film.innerText(), title);
    assert.equal(await input.inputValue(), title);
  }
  assert.equal(await page.locator("#progress").getAttribute("value"), "2");
});

test("the grader distinguishes whole amounts and accepts equivalent currency notation", async () => {
  await resume(10);
  const editor = page.locator("#source");
  const wrong = samples.appendTicket.replace("ticket.count +", "(ticket.count + 10) +").replace("ticket.total;", "(ticket.total * 10);");
  await editor.fill(wrong);
  await page.locator("#run").click();
  await page.locator('#feedback[data-kind="error"]').waitFor();
  assert.match(await page.locator("#feedback").innerText(), /1 张、¥17/);
  const correct = samples.appendTicket.replace('" 张 ¥" + ticket.total', '" 张 " + ticket.total + "元"');
  await editor.fill(correct);
  await page.locator("#run").click();
  await page.locator('#feedback[data-kind="ok"]').waitFor();
});

test("finishing an old export after editing or switching lessons does not download it", async () => {
  await resume(12);
  let release;
  const fetching = page.waitForRequest(request => request.url().endsWith("independent.html"));
  const held = new Promise(resolve => { release = resolve; });
  await page.route("**/independent.html", async route => {
    await held;
    await route.fallback();
  });
  const downloads = [];
  page.on("download", download => downloads.push(download));
  await page.locator("#download").click();
  await fetching;
  assert.equal(await page.locator("#download").isDisabled(), true);
  const cancelled = page.waitForEvent("requestfailed", r => r.url().endsWith("independent.html"));
  await page.selectOption("#chapters", "0");
  await page.locator("#source").fill("// 修改中");
  release();
  await cancelled;
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  assert.equal(downloads.length, 0);
  assert.equal(await page.locator("#download").isVisible(), false);
  assert.match(await page.locator("#project-note").innerText(), /第 1 场/);
});

test("Enter carries indentation, native undo works, and a syntax error labels the retained preview", async () => {
  const editor = page.locator("#source");
  await page.frameLocator("#screen").locator("#sign").waitFor();
  await editor.fill("  if (true) {");
  await page.reload();
  await page.locator("#run:enabled").waitFor();
  await editor.focus();
  await editor.evaluate(field => field.setSelectionRange(field.value.length, field.value.length));
  await editor.press("Enter");
  assert.equal(await editor.inputValue(), "  if (true) {\n    ");
  await editor.press(process.platform === "darwin" ? "Meta+z" : "Control+z");
  assert.equal(await editor.inputValue(), "  if (true) {");
  await page.locator("#run").click();
  await page.locator('#feedback[data-kind="error"]').waitFor();
  await page.waitForFunction(() => document.getElementById("preview-title").textContent === "上次试映的票面");
});

test("all twelve lessons unlock in order and the student's project downloads", async () => {
  const editor = page.locator("#source");
  let stage = 0;
  for (const [name, body] of Object.entries(samples)) {
    assert.equal(await page.locator("#fn-name").textContent(), name);
    assert.equal(await page.locator("#chapters option:enabled").count(), stage + 1);
    await editor.fill(body);
    await page.locator("#run").click();
    await page.locator('#feedback[data-kind="ok"]').waitFor();
    assert.equal(await page.locator("#progress").getAttribute("value"), String(++stage));
    if (stage === 8) {
      await page.getByRole("link", {name: /做散场投票牌/}).click();
      await page.getByRole("heading", {name: "散场投票牌"}).waitFor();
      await page.getByLabel("我的实现思路").fill("两部片分别记票，每点一次比较当前票数。");
      await page.locator("#vote-tie").check();
      await page.reload();
      assert.match(await page.getByLabel("我的实现思路").inputValue(), /分别记票/);
      assert.equal(await page.locator("#vote-tie").isChecked(), true);
      assert.equal(await page.locator("#first-page output").textContent(), "自验 1 / 4");
      await page.getByRole("link", {name: /回到第 9 场/}).click();
      await page.locator("#run:enabled").waitFor();
    } else if (stage === 12) {
      await page.getByRole("link", {name: /进入结课验收/}).click();
      await page.getByRole("heading", {name: "入场计数器"}).waitFor();
      assert.equal(await page.locator("#brief output").textContent(), "自验 0 / 6");
      await page.locator("#change-request summary").click();
      await page.locator("#count-reopen").check();
      await page.getByRole("link", {name: /返回放映室/}).click();
      await page.locator("#extra-lesson").click();
    } else {
      await page.locator("#next").click();
    }
  }
  assert.equal(await editor.inputValue(), "");
  assert.match(await page.locator("#download").textContent(), /基础/);
  const download = page.waitForEvent("download");
  await page.locator("#download").click();
  const project = await download;
  assert.equal(project.suggestedFilename(), "corner-cinema.zip");
  assert.equal(await project.failure(), null);
});

test("export rechecks saved drafts when assets finish loading", async () => {
  await resume(12);
  const other = await context.newPage();
  await other.goto(base);
  await other.locator("#run:enabled").waitFor();
  await other.selectOption("#chapters", "0");
  let release;
  const held = new Promise(resolve => { release = resolve; });
  await page.route("**/independent.html", async route => {
    await held;
    await route.fallback();
  });
  const fetching = page.waitForRequest(request => request.url().endsWith("independent.html"));
  const downloads = [];
  page.on("download", download => downloads.push(download));
  await page.locator("#download").click();
  await fetching;
  await other.locator("#source").fill('sign.textContent = "重写中";');
  release();
  await page.waitForFunction(() => document.getElementById("feedback").textContent.includes("另一页"));
  assert.equal(downloads.length, 0);
  assert.equal(await page.locator("#download").isVisible(), false);
});
