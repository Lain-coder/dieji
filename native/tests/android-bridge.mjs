// This exercises the APK's JS in a mobile viewport. A mock Android port drives
// the same pull protocol as Exports.java. It does not replace a device test.
import { chromium } from "playwright";
import { readFileSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
const version = JSON.parse(readFileSync("package.json")).version;
const origin = "https://appassets.androidplatform.net";
const policy = readFileSync("native/android/MainActivity.java", "utf8")
  .split("String POLICY = ")[1]
  .split('";')[0]
  .replaceAll(/"\s*\+\s*"/g, "")
  .slice(1);
assert(policy.startsWith("default-src 'none'"));
const mime = {
  "index.html": "text/html",
  "192.png": "image/png",
  "app.css": "text/css",
  "app.js": "text/javascript",
  "export.js": "text/javascript",
  "notices.txt": "text/plain",
};
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
const viewport = { width: 390, height: 844 };
const ctxs = [];
const button = (p, name) =>
  p.getByRole("button", { name, exact: true }).first();
async function device() {
  const ctx = await browser.newContext({
    viewport,
    hasTouch: true,
    isMobile: true,
    deviceScaleFactor: 1,
  });
  ctxs.push(ctx);
  ctx.setDefaultTimeout(7500);
  ctx.on("weberror", (e) => errors.push(e.error().message));
  await ctx.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    const file = url.pathname.slice(1);
    if (url.origin !== origin || !Object.hasOwn(mime, file)) {
      errors.push("unexpected resource: " + url);
      return route.abort();
    }
    return route.fulfill({
      body: readFileSync("work/native/android-assets/" + file),
      headers: {
        "Content-Security-Policy": policy,
        "Cache-Control": "no-store",
        "Content-Type": mime[file] + "; charset=utf-8",
      },
    });
  });
  const p = await ctx.newPage();
  p.on("dialog", async (d) => {
    errors.push(d.message());
    await d.dismiss();
  });
  p.on("console", (msg) => {
    if (msg.type() === "error") errors.push(msg.text());
  });
  await p.goto(origin + "/index.html");
  await p.getByText("打开工作区").waitFor();
  await attach(p);
  return p;
}
async function attach(p) {
  await p.evaluate(() => {
    const pair = new MessageChannel();
    const host = pair.port1;
    window.finished = [];
    let header, chunks;
    host.onmessage = ({ data }) => {
      if (data === "finish") {
        window.finished.push({ ...header, chunks });
        host.postMessage("done");
      } else if (data.startsWith("chunk:")) {
        chunks.push(data.slice(6));
        host.postMessage("pull");
      } else if (data === "abort") throw Error("Bridge aborted");
      else {
        header = JSON.parse(data);
        chunks = [];
        if (window.cancelNext) {
          window.cancelNext = false;
          host.postMessage("cancel");
        } else host.postMessage("pull");
      }
    };
    window.postMessage("dieji-export-v1", location.origin, [pair.port2]);
  });
}
async function read(p) {
  await p.waitForFunction(() => window.finished.length);
  const { mime, name, size, chunks } = await p.evaluate(() =>
    window.finished.shift(),
  );
  const bytes = Buffer.concat(chunks.map((c) => Buffer.from(c, "base64")));
  assert.equal(size, bytes.length);
  for (const c of chunks) assert(c.length <= 65536);
  assert(name.length > 0);
  return { mime, name, bytes };
}
async function nav(p, name) {
  await button(p, "菜单").click();
  await button(p, name).click();
}
async function save(p) {
  await button(p, "保存").click();
  await p.locator("dialog").waitFor({ state: "hidden" });
}
async function join(p, bytes) {
  await button(p, "从其他设备加入").click();
  await p
    .locator("dialog input[type=file]")
    .setInputFiles({
      name: "transfer.dieji.json",
      mimeType: "application/json",
      buffer: bytes,
    });
  await button(p, "加入项目").click();
  await p.locator("dialog").waitFor({ state: "hidden" });
}
try {
  const p = await device();
  await button(p, "关于迭记").click();
  await p.getByText("Android 体验版 · v" + version).waitFor();
  await p.getByText("开源许可与第三方声明").click();
  await p.getByText("MIT License", { exact: false }).first().waitFor();
  assert.equal(await p.getByText("安装迭记").count(), 0);
  await button(p, "关闭").click();
  await p.getByText("创建我的项目").click();
  await p.getByLabel("项目名称").fill("折页工作室");
  await button(p, "创建项目").click();
  await button(p, "新建任务").click();
  await p.getByLabel("标题", { exact: true }).fill("校对发布说明");
  await save(p);
  await p.reload();
  await p.getByText("校对发布说明").waitFor();
  await attach(p);
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
  );
  assert.equal(
    await p.evaluate(
      async () => (await navigator.serviceWorker.getRegistrations()).length,
    ),
    0,
  );
  await p.screenshot({ path: "outputs/Dieji-Android-simulated.png" });
  await nav(p, "资料库");
  await button(p, "新建资料").click();
  await p.getByLabel("标题", { exact: true }).fill("测试附件");
  await p.getByLabel("版本号").fill("v1");
  await p.getByLabel("版本说明 / 来源").fill("验证分块读写");
  const payload = Buffer.alloc(158123, 119);
  payload[130000] = 42;
  await p
    .locator("dialog input[type=file]")
    .setInputFiles({
      name: "test.bin",
      mimeType: "application/octet-stream",
      buffer: payload,
    });
  await save(p);
  await p.getByText("测试附件").first().click();
  await p.locator("dialog details summary").first().click();
  await p.getByRole("link", { name: "test.bin" }).first().click();
  const attachment = await read(p);
  assert.equal(attachment.name, "test.bin");
  assert.deepEqual(attachment.bytes, payload);
  await button(p, "关闭").click();
  console.log(
    "PASS 390×844 packaged Android UI, saved task after reload, file chunk round trip",
  );
  await nav(p, "数据与同步");
  await p.evaluate(() => (window.cancelNext = true));
  await button(p, "导出同步包").click();
  await p.waitForFunction(() => window.cancelNext === false);
  await button(p, "导出同步包").click();
  const file = await read(p);
  assert.equal(file.mime, "application/json");
  assert.equal(JSON.parse(file.bytes).format, "dieji-sync-1");
  await button(p, "关闭").click();
  await nav(p, "数据与备份");
  await button(p, "导出 JSON 备份").click();
  const backup = await read(p);
  assert.equal(JSON.parse(backup.bytes).format, "dieji-1");
  assert(backup.bytes.includes("校对发布说明"));
  await button(p, "关闭").click();
  const second = await device();
  await join(second, file.bytes);
  await second.getByText("校对发布说明").first().waitFor();
  if (process.argv[2]) {
    const another = await device();
    await join(another, readFileSync(process.argv[2]));
    await another.getByText("验证独立启动与数据保留").first().waitFor();
    if (process.argv[3]) {
      await button(another, "新建任务").click();
      await another
        .getByLabel("标题", { exact: true })
        .fill("手机端添加的任务");
      await save(another);
      await nav(another, "数据与同步");
      await button(another, "导出同步包").click();
      const response = await read(another);
      writeFileSync(process.argv[3], response.bytes, { flag: "wx" });
    }
    console.log("PASS Windows EXE sync file opened in Android JS");
  }
  assert.deepEqual(errors, []);
  console.log(
    "PASS cancelled save, sync file, backup, join on second mobile profile, no network requests",
  );
} catch (e) {
  console.error(errors.slice(0, 4));
  for (const ctx of ctxs)
    console.error(
      (await ctx.pages()[0].locator("body").innerText()).slice(0, 350),
    );
  throw e;
} finally {
  await browser.close();
}
