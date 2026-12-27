import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { chromium } from "playwright";
import assert from "node:assert/strict";
let generation = "one";
const app = createServer((req, res) => {
  const key = req.url === "/" ? "index.html" : req.url.slice(1);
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
  let body = readFileSync("dist/" + key);
  if (key === "sw.js")
    body = body.toString().replace(/"([a-f0-9]{16})"/, '"' + generation + '"');
  if (key === "index.html")
    body = body
      .toString()
      .replace("<title>迭记</title>", "<title>" + generation + "</title>");
  res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(body);
});
await new Promise((resolve) => app.listen(0, "127.0.0.1", resolve));
const url = "http://127.0.0.1:" + app.address().port + "/";
const browser = await chromium.launch({ channel: "chrome" });
try {
  const context = await browser.newContext();
  context.setDefaultTimeout(8000);
  const p = await context.newPage();
  await p.goto(url);
  await p.getByText("体验示例项目").click();
  await p.getByText("当前任务").waitFor();
  await p.waitForFunction(() => navigator.serviceWorker.controller);
  assert.equal(await p.title(), "one");
  generation = "two";
  await p.evaluate(async () => {
    await (await navigator.serviceWorker.ready).update();
  });
  await p.waitForFunction(
    async () => !!(await navigator.serviceWorker.ready).waiting,
  );
  assert.equal(await p.title(), "one");
  await p.close();
  const next = await context.newPage();
  await next.goto(url);
  await next.waitForFunction(async () =>
    (await caches.keys()).some((k) => k === "dieji-shell-two"),
  );
  await context.setOffline(true);
  await next.reload();
  assert.equal(await next.title(), "two");
  await next.getByText("当前任务").waitFor();
  assert.deepEqual(
    await next.evaluate(async () =>
      (await caches.keys()).filter((k) => k.startsWith("dieji-shell-")),
    ),
    ["dieji-shell-two"],
  );
  console.log(
    "PASS update waited for active clients, retired old shell, retained data offline",
  );
} finally {
  await browser.close();
  app.close();
}
