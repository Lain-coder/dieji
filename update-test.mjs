import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
import { join } from "node:path";

// With an optional v0.1 dist directory, exercise the actual legacy UI, database
// and worker instead of simulating an update with two builds of the new shell.
const previous = process.argv[2];
async function until(page, predicate, arg) {
  for (let tries = 0; tries < 100; tries++) {
    if (await page.evaluate(predicate, arg)) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw Error("Timed out waiting for the service worker to switch versions");
}
const button = (page, name) =>
  page.getByRole("button", { name, exact: true }).first();
async function backup(page) {
  await button(page, "数据与备份").click();
  const dl = page.waitForEvent("download");
  await button(page, "导出 JSON 备份").click();
  const data = JSON.parse(readFileSync(await (await dl).path(), "utf8"));
  await button(page, "关闭").click();
  return data;
}
async function exerciseLegacy(page) {
  const save = async () => {
    await button(page, "保存").click();
    await page.locator("dialog").waitFor({ state: "hidden" });
  };
  page.on("dialog", (d) => d.accept());
  await page.getByText("创建我的项目").click();
  await page.getByLabel("项目名称").fill("旧版升级测试");
  await button(page, "创建项目").click();
  await page.getByText("当前任务").waitFor();
  assert.equal(
    await button(page, "数据与同步").count(),
    0,
    "Expected a v0.1 build",
  );
  await button(page, "新建任务").click();
  await page.getByLabel("标题").fill("旧版任务");
  await save();
  await button(page, "资料库").click();
  await button(page, "新建资料").click();
  await page.getByLabel("标题").fill("旧资料");
  await page.getByLabel("版本号").fill("v1");
  await page.locator("dialog input[type=file]").setInputFiles({
    name: "legacy.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("legacy sample"),
  });
  await save();
  await button(page, "会议与决策").click();
  await button(page, "新建讨论").click();
  await page.getByLabel("标题").fill("旧确认记录");
  await page.locator("dialog input[type=checkbox]").first().check();
  await page.getByLabel("状态", { exact: true }).selectOption("已确认");
  await page.getByLabel("确认人（本地登记）").fill("测试员");
  await save();
  return backup(page);
}
let generation = "one";
const app = createServer((req, res) => {
  if (req.url === "/watch") {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<title>observer</title>");
    return;
  }
  const key =
    req.url === "/dieji/" ? "index.html" : req.url.slice("/dieji/".length);
  if (
    !/^(app\.(css|js)|index\.html|manifest\.webmanifest|sw\.js|\d+\.png)$/.test(
      key,
    )
  ) {
    res.writeHead(404);
    res.end();
    return;
  }
  const type = {
    html: "text/html",
    js: "text/javascript",
    css: "text/css",
    webmanifest: "application/manifest+json",
    png: "image/png",
  }[key.split(".").pop()];
  let body = readFileSync(
    join(previous && generation === "one" ? previous : "dist", key),
  );
  if (!previous && key === "sw.js")
    body = body.toString().replace(/"([a-f0-9]{16})"/, '"' + generation + '"');
  if (!previous && key === "index.html")
    body = body
      .toString()
      .replace("<title>迭记</title>", "<title>" + generation + "</title>");
  res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
});
await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + app.address().port + "/dieji/";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const context = await browser.newContext();
  context.setDefaultTimeout(8000);
  const p = await context.newPage();
  await p.goto(url);
  const old = previous ? await exerciseLegacy(p) : undefined;
  if (!previous) {
    await p.getByText("体验示例项目").click();
    await p.getByText("当前任务").waitFor();
  }
  await p.waitForFunction(() => navigator.serviceWorker.controller);
  const [oldCache] = await p.evaluate(() => caches.keys());
  assert(oldCache?.startsWith("dieji-shell-"));
  const session = await context.newCDPSession(p);
  assert.equal((await session.send("Page.getAppId")).appId, url);
  generation = "two";
  await p.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  await until(p, async () => !!(await navigator.serviceWorker.ready).waiting);
  if (!previous) assert.equal(await p.title(), "one");
  // The cache is populated during install, before the new worker is active.
  const observer = await context.newPage();
  await observer.goto(new URL("/watch", url).href);
  await p.close();
  await until(
    observer,
    async (oldKey) => {
      const reg = await navigator.serviceWorker.getRegistration("/dieji/");
      return (
        reg?.active?.state === "activated" &&
        !reg.waiting &&
        !reg.installing &&
        !(await caches.keys()).includes(oldKey)
      );
    },
    oldCache,
  );
  await observer.close();
  await context.setOffline(true);
  const next = await context.newPage();
  await next.goto(url);
  await next.getByText("当前任务").waitFor();
  const cachesLeft = await next.evaluate(async () =>
    (await caches.keys()).filter((k) => k.startsWith("dieji-shell-")),
  );
  assert.equal(cachesLeft.length, 1);
  assert.notEqual(cachesLeft[0], oldCache);
  if (previous) {
    await button(next, "数据与同步").waitFor();
    assert.deepEqual(await backup(next), old);
    await button(next, "会议与决策").click();
    await next.getByText("旧确认记录").click();
    await next.getByText("查看确认快照").click();
    const dl = next.waitForEvent("download");
    await next.getByRole("link", { name: "legacy.txt" }).click();
    assert.equal(
      readFileSync(await (await dl).path(), "utf8"),
      "legacy sample",
    );
    console.log(
      "PASS migration from v0.1 UI, full backup equality and snapshot download",
    );
  } else {
    assert.equal(await next.title(), "two");
    assert.deepEqual(cachesLeft, ["dieji-shell-two"]);
  }
  console.log(
    "PASS update waited for active clients, retired old shell, retained data offline",
  );
} finally {
  await browser.close();
  app.close();
}
