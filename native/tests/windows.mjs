import { chromium } from "playwright";
import assert from "node:assert/strict";
import { spawn, execFile } from "node:child_process";
import { createServer } from "node:net";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { resolve } from "node:path";
import fs from "node:fs";

const version = JSON.parse(fs.readFileSync("package.json")).version;
const exe = resolve("outputs/Dieji-" + version + "-Windows-x64-preview.exe");
const dir = fs.mkdtempSync(resolve("work/native/windows-test-"));
const profile = resolve(dir, "isolated-profile");
const origin = "https://workspace.dieji.invalid";
const title = "工作区验收";
const task = "验证独立启动与数据保留";
let child, browser, page;
const errors = [];
async function ui(action, path = "") {
  await promisify(execFile)(
    "pwsh.exe",
    [
      "-NoProfile",
      "-NonInteractive",
      "-File",
      resolve("native/tests/windows-ui.ps1"),
      "-AppId",
      String(child.pid),
      "-Action",
      action,
      "-Path",
      path,
    ],
    { windowsHide: true, timeout: 18000 },
  );
}
async function until(check, message, count = 120) {
  for (let i = 0; i < count; i++) {
    if (await check()) return;
    await delay(150);
  }
  throw Error(message);
}
async function start() {
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise((res) => socket.close(res));
  const endpoint = "http://127.0.0.1:" + port;
  child = spawn(exe, [], {
    windowsHide: true,
    stdio: "ignore",
    cwd: dir,
    env: {
      ...process.env,
      WEBVIEW2_USER_DATA_FOLDER: profile,
      WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:
        "--remote-debugging-port=" +
        port +
        " --remote-debugging-address=127.0.0.1 --disable-background-networking",
    },
  });
  await until(async () => {
    if (child.exitCode !== null) throw Error("EXE exited " + child.exitCode);
    return fetch(endpoint + "/json/version").then(
      (r) => r.ok,
      () => false,
    );
  }, "No response from test WebView2");
  assert(
    fs.existsSync(profile),
    "Test must only run inside the isolated profile",
  );
  browser = await chromium.connectOverCDP(endpoint);
  await until(() => {
    page = browser
      .contexts()
      .flatMap((ctx) => ctx.pages())
      .find((p) => p.url() === origin + "/index.html");
    return !!page;
  }, "Embedded UI did not open");
  // Leave download handling to the executable, not to Playwright.
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Browser.setDownloadBehavior", {
    behavior: "default",
    eventsEnabled: true,
  });
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("request", (r) => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== origin)
      errors.push(r.url());
  });
  const details = await page.evaluate(async () => ({
    secure: window.isSecureContext && !!crypto.randomUUID && !!indexedDB,
    standalone: (await navigator.serviceWorker.getRegistrations()).length === 0,
    assets: performance
      .getEntriesByType("resource")
      .every((r) => r.name.startsWith(location.origin + "/")),
  }));
  assert.deepEqual(details, { secure: true, standalone: true, assets: true });
}
async function finish() {
  if (!child || child.exitCode !== null) return;
  await ui("close");
  await until(() => child.exitCode !== null, "App did not exit", 50);
  await browser?.close();
  assert.equal(child.exitCode, 0);
}
const btn = (name) => page.getByRole("button", { name, exact: true }).first();
async function download(name, filename) {
  const path = resolve(dir, filename);
  await Promise.all([ui("save", path), btn(name).click()]);
  await until(
    () => fs.existsSync(path) && fs.statSync(path).size > 0,
    "Export missing",
  );
  return JSON.parse(fs.readFileSync(path, "utf8"));
}
try {
  await start();
  await page.getByText("打开工作区").waitFor();
  await btn("关于迭记").click();
  await page.getByText("Windows 体验版 · v" + version).waitFor();
  await page.getByText("开源许可与第三方声明").click();
  await page
    .getByText("Microsoft.NETCore.App.Runtime.win-x64/")
    .first()
    .waitFor();
  await btn("关闭").click();
  await page.getByText("创建我的项目").click();
  await page.getByLabel("项目名称").fill(title);
  await btn("创建项目").click();
  await btn("新建任务").click();
  await page.getByLabel("标题", { exact: true }).fill(task);
  await page.locator("html[data-draft]").waitFor({ state: "attached" });
  await ui("close");
  await ui("cancel");
  assert.equal(
    await page.getByLabel("标题", { exact: true }).inputValue(),
    task,
  );
  await btn("保存").click();
  await page.locator("dialog").waitFor({ state: "hidden" });
  await page.getByText(task).first().waitFor();
  console.log(
    "PASS single EXE launch, isolated storage, cancel closing draft, save",
  );
  await finish();
  await start();
  await page.getByText(task).first().waitFor();
  await page.getByText(title).first().waitFor();
  console.log("PASS close and reopen with persisted records");
  await page.screenshot({ path: "outputs/Dieji-Windows-preview.png" });
  await btn("数据与同步").click();
  const sync = await download("导出同步包", "exchange.dieji.json");
  assert.equal(sync.format, "dieji-sync-1");
  assert(JSON.stringify(sync).includes(task));
  await btn("关闭").click();
  await btn("数据与备份").click();
  const backup = await download("导出 JSON 备份", "backup.json");
  assert.equal(backup.format, "dieji-1");
  assert(JSON.stringify(backup).includes(task));
  await btn("关闭").click();
  console.log("PASS native Save As, sync and backup content");
  await page.locator("nav button").nth(4).click();
  await btn("新建资料").click();
  await page.getByLabel("标题", { exact: true }).fill("验收记录");
  await page.getByLabel("版本号").fill("v1");
  await page.getByLabel("版本说明 / 来源").fill("验证附件导出");
  const payload = Buffer.from("Dieji 客户端附件测试\n".repeat(100));
  await page
    .locator("dialog input[type=file]")
    .setInputFiles({
      name: "test.txt",
      mimeType: "text/plain",
      buffer: payload,
    });
  await btn("保存").click();
  await page.locator("dialog").waitFor({ state: "hidden" });
  await page.getByText("验收记录").first().click();
  await page.locator("dialog details summary").first().click();
  const path = resolve(dir, "attachment.txt");
  await Promise.all([
    ui("save", path),
    page.getByRole("link", { name: "test.txt" }).first().click(),
  ]);
  await until(
    () => fs.existsSync(path) && fs.statSync(path).size > 0,
    "Attachment missing",
  );
  assert.deepEqual(fs.readFileSync(path), payload);
  await btn("关闭").click();
  console.log("PASS native attachment content");
  if (process.argv.includes("--exchange")) {
    const reply = resolve(dir, "response.dieji.json");
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        "native/tests/android-bridge.mjs",
        resolve(dir, "exchange.dieji.json"),
        reply,
      ],
      { timeout: 65000, windowsHide: true },
    );
    console.log(stdout.trim());
    await btn("数据与同步").click();
    await page.locator("dialog input[type=file]").setInputFiles(reply);
    await btn("确认合并").click();
    await page.getByText("已导入并保存到本机。").waitFor();
    await btn("关闭").click();
    await page.locator("dialog").waitFor({ state: "hidden" });
    await page.getByText("验收记录").first().waitFor();
    await page.locator("nav button").first().click();
    await page.getByText("手机端添加的任务").first().waitFor();
    await page.getByText(task).first().waitFor();
    console.log(
      "PASS Windows EXE ↔ Android JS round trip with concurrent local changes",
    );
  }
  await page.context().setOffline(true);
  await page.reload();
  await page.getByText(task).first().waitFor();
  assert.equal(await page.evaluate(() => navigator.onLine), false);
  if (process.argv.includes("--exchange"))
    await page.getByText("手机端添加的任务").first().waitFor();
  console.log("PASS offline reload and local data after merge");
  assert.deepEqual(errors, []);
  await finish();
} catch (e) {
  if (page && !page.isClosed()) {
    console.error(
      (
        await page
          .locator("body")
          .innerText({ timeout: 1000 })
          .catch(() => "")
      ).slice(0, 300),
    );
  }
  console.error("Test profile", dir);
  throw e;
} finally {
  if (child?.exitCode === null) {
    await browser?.close().catch(() => {});
    child.kill();
  }
}
