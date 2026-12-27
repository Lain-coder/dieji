import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
const url = "http://127.0.0.1:41740/";
fs.mkdirSync("work", { recursive: true });
fs.mkdirSync("outputs", { recursive: true });
const profile = fs.mkdtempSync("work/install-");
const context = await chromium.launchPersistentContext(profile, {
  channel: "chrome",
  viewport: null,
  headless: false,
  args: ["--disable-background-networking"],
});
context.setDefaultTimeout(10000);
const page = context.pages()[0];
const session = await context.newCDPSession(page);
const app = { manifestId: url };
let installed = false;
try {
  await page.goto(url);
  await page.getByText("体验示例项目").click();
  await page.getByText("当前任务").waitFor();
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  assert.deepEqual(
    (await session.send("Page.getInstallabilityErrors")).installabilityErrors,
    [],
  );
  await session.send("PWA.install", app);
  installed = true;
  await session.send("PWA.changeAppUserSettings", {
    ...app,
    displayMode: "standalone",
  });
  const next = context.waitForEvent("page");
  await session.send("PWA.launch", app);
  const launched = await next;
  await launched.getByText("当前任务").waitFor();
  await launched.waitForFunction(
    () => matchMedia("(display-mode:standalone)").matches,
  );
  console.log(
    "PASS Chrome PWA.install, standalone window launch",
    await launched.evaluate(() => ({
      mode: matchMedia("(display-mode:standalone)").matches,
      origin: location.origin,
    })),
  );
  await launched.screenshot({ path: "outputs/standalone.png" });
} finally {
  try {
    if (installed) await session.send("PWA.uninstall", app);
  } finally {
    await context.close();
    fs.rmSync(profile, { recursive: true, force: true });
  }
}
