import { chromium } from "playwright";
import assert from "node:assert/strict";
import fs from "node:fs";
const url =
  process.env.DIEJI_PREVIEW === "1"
    ? "http://127.0.0.1:41741/"
    : "http://127.0.0.1:41740/";
const profile = fs.mkdtempSync(
  (fs.mkdirSync("work", { recursive: true }), "work/browser-"),
);
fs.mkdirSync("outputs", { recursive: true });
const errors = [],
  requests = new Set();
let ctx, p;
async function launch(offline = false) {
  ctx = await chromium.launchPersistentContext(profile, {
    channel: "chrome",
    viewport: { width: 1440, height: 900 },
    offline,
    args: ["--disable-background-networking"],
  });
  ctx.setDefaultTimeout(4500);
  ctx.on("request", (r) => requests.add(new URL(r.url()).origin));
  ctx.on("weberror", (e) => errors.push(e.error().message));
  p = ctx.pages()[0];
  p.on("dialog", (d) => d.accept());
  await p.goto(url);
}
const text = (s) => p.getByText(s, { exact: true }).first();
const click = (s) =>
  p
    .getByText(s, {
      exact: ![
        "阅读界面默认收起工具栏",
        "设计稿",
        "确定交付范围",
        "数据与备份",
      ].includes(s),
    })
    .first()
    .click();
const button = (s) =>
  p.getByRole("button", { name: s, exact: true }).first().click();
const input = (s) => p.getByLabel(s, { exact: true }).first();
const field = (s, v) => input(s).fill(v);
const nav = async (i) => {
  if (p.viewportSize().width < 800) await button("菜单");
  await p.locator("nav button").nth(i).click();
};
const save = async () => {
  await button("保存");
  await p.locator("dialog").waitFor({ state: "hidden" });
};
const shot = async (name) => {
  assert(
    await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
    name + " overflow",
  );
  await p.screenshot({
    path: "outputs/" + name + ".png",
    animations: "disabled",
  });
};
async function backup() {
  await click("数据与备份");
  const dl = p.waitForEvent("download");
  await click("导出 JSON 备份");
  const data = JSON.parse(fs.readFileSync(await (await dl).path(), "utf8"));
  await button("关闭");
  return data;
}
const restore = async (data) =>
  p.locator("input[type=file]").setInputFiles({
    name: "backup.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
try {
  await launch();
  await text("打开工作区").waitFor();
  await p.evaluate(() => navigator.serviceWorker.ready.then(() => true));
  const session = await ctx.newCDPSession(p);
  assert.deepEqual(
    (await session.send("Page.getInstallabilityErrors")).installabilityErrors,
    [],
  );
  await shot("welcome");
  await p.getByText("体验示例项目").first().click();
  await text("当前任务").waitFor();
  await shot("overview");
  const demo = await backup();
  assert.equal(demo.scope, "demo");
  await nav(1);
  await shot("tasks");
  await field("搜索", "长文");
  assert.equal(await p.locator(".row").count(), 1);
  await field("搜索", "");
  await input("负责人筛选").selectOption({ label: "叶宁" });
  assert.equal(await p.locator(".row").count(), 3);
  await input("分组").selectOption("module");
  await input("状态筛选").selectOption("进行中");
  assert.equal(await p.locator(".row").count(), 1);
  await nav(3);
  await click("阅读界面默认收起工具栏");
  await click("查看确认快照");
  assert((await p.locator("dialog").innerText()).includes("v1.0"));
  await p.locator("dialog").evaluate((d) => (d.scrollTop = d.scrollHeight));
  await shot("decision");
  await button("关闭");
  await nav(2);
  await click("计划安排");
  await shot("calendar");
  await p.setViewportSize({ width: 390, height: 844 });
  for (const i of [0, 1, 2, 3, 4, 5]) {
    await nav(i);
    await shot("mobile-" + i);
    await p.locator("header .primary").click();
    assert(
      await p
        .locator("dialog")
        .evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
    );
    await button("关闭");
    if (i === 2) {
      await click("计划安排");
      assert.equal(await p.locator(".plan").count(), 10);
      await shot("schedule");
    }
  }
  console.log(
    "PASS installability, six sections, responsive layouts, search and filters",
  );
  await p.setViewportSize({ width: 1440, height: 900 });
  await click("示例项目");
  await click("创建我的项目");
  await field("项目名称", "验收工作台");
  await click("创建项目");
  await text("验收工作台").waitFor();
  assert.equal(await p.locator(".row").count(), 0);
  await nav(5);
  await click("新建成员");
  await field("姓名", "测试员");
  await save();
  await nav(1);
  await p.keyboard.press("n");
  await field("标题", "离线交付");
  await input("负责人").selectOption({ label: "测试员" });
  await input("状态").selectOption("进行中");
  await field("开始日期", "2026-12-20");
  await field("截止日期", "2026-12-19");
  await button("保存");
  await text("请检查任务状态和起止日期").waitFor();
  await field("截止日期", "2026-12-29");
  await save();
  await click("离线交付");
  await click("发起关联讨论");
  assert.equal(
    await input("关联任务").locator("option:checked").innerText(),
    "离线交付",
  );
  await button("关闭");
  await nav(4);
  await click("新建资料");
  await field("标题", "设计稿");
  await field("版本号", "r1");
  await field("版本说明 / 来源", "最初版本");
  await p.locator("dialog input[type=file]").setInputFiles({
    name: "test.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("test"),
  });
  await save();
  await nav(3);
  await click("新建讨论");
  await field("标题", "确定交付范围");
  await input("关联任务").selectOption({ label: "离线交付" });
  await p.locator("dialog input[type=checkbox]").first().check();
  await input("状态").selectOption("已确认");
  await field("确认人（本地登记）", "测试员");
  await save();
  await nav(4);
  await click("设计稿");
  await click("添加版本");
  await field("版本号", "r2");
  await field("版本说明 / 来源", "新版本");
  await save();
  await nav(3);
  await click("确定交付范围");
  await field("添加评论", "补充备注");
  await save();
  await click("确定交付范围");
  await click("查看确认快照");
  await text("最初版本").waitFor();
  const fileDownload = p.waitForEvent("download");
  await p.getByRole("link", { name: "test.txt" }).click();
  assert.equal(
    fs.readFileSync(await (await fileDownload).path(), "utf8"),
    "test",
  );
  await button("关闭");
  await nav(1);
  await click("离线交付");
  const other = await ctx.newPage();
  await other.goto(url);
  await other.getByText("离线交付", { exact: true }).click();
  await other.getByLabel("模块", { exact: true }).fill("并发测试");
  await other.getByRole("button", { name: "保存", exact: true }).click();
  await other.locator("dialog").waitFor({ state: "hidden" });
  await input("状态").selectOption("已完成");
  await save();
  // BroadcastChannel removes completed tasks from the other overview immediately.
  await other
    .getByText("离线交付", { exact: true })
    .waitFor({ state: "hidden" });
  await other.locator("nav button").nth(1).click();
  await other.getByText("离线交付", { exact: true }).click();
  await other.getByLabel("模块", { exact: true }).fill("其他窗口");
  await click("离线交付");
  await field("模块", "本窗口");
  await other.getByRole("button", { name: "保存", exact: true }).click();
  await other.locator("dialog").waitFor({ state: "hidden" });
  const conflict = p.waitForEvent("dialog");
  await save();
  assert((await conflict).message().includes("其他窗口"));
  await other.close();
  await click("离线交付");
  assert.equal(await input("模块").inputValue(), "本窗口");
  await button("关闭");
  await nav(2);
  assert.equal(await p.locator(".event").count(), 2);
  const real = await backup();
  assert(!JSON.stringify(real).includes("折页阅读器"));
  assert.equal(
    real.items.find((x) => x.kind === "note").logs.find((l) => l.decision)
      .snaps[0].label,
    "r1",
  );
  console.log(
    "PASS CRUD, dates, file, version snapshot, timeline and concurrent edits",
  );
  await nav(1);
  await click("离线交付");
  await button("归档");
  await button("归档记录");
  await click("离线交付");
  await button("取消归档");
  await click("数据与备份");
  await restore(demo);
  await p.getByText("示例与正式项目不能互相恢复").waitFor();
  await restore({ ...real, items: [...real.items, real.items[0]] });
  await p.getByText("备份格式或引用无效，原数据未改动").waitFor();
  await restore(real);
  await click("确认恢复");
  await text("当前任务").waitFor();
  assert.deepEqual((await backup()).items, real.items);
  await click("数据与备份");
  await click("查看上次恢复前的副本");
  await text("确认恢复").waitFor();
  await button("关闭");
  await p.locator(".switch").click();
  await p.getByText("体验示例项目").first().click();
  assert.deepEqual(await backup(), demo);
  await p.locator(".switch").click();
  await click("进入本地项目");
  // The switch reads IndexedDB asynchronously. Verify the selected project
  // before disconnecting, and verify that the same project reopens offline.
  const localProject = p
    .locator(".switch")
    .getByText("验收工作台", { exact: true });
  await localProject.waitFor();
  await ctx.setOffline(true);
  await p.reload();
  await localProject.waitFor();
  await nav(1);
  await click("离线交付");
  await field("添加评论", "断网保存");
  await save();
  await ctx.close();
  await launch(true);
  await text("验收工作台").waitFor();
  await nav(1);
  await click("离线交付");
  await p.getByText("断网保存").waitFor();
  await button("关闭");
  assert((await p.evaluate(() => navigator.onLine)) === false);
  console.log(
    "PASS archive, restore, invalid files, isolated demo, offline write and cold restart",
  );
  assert.deepEqual(errors, []);
  console.log([...requests]);
  const external = [...requests].filter((o) => o !== new URL(url).origin);
  // Host security software may inject an independent monitoring script on Windows.
  for (const origin of external) {
    assert.equal(
      new URL(origin).hostname,
      "gc.kis.v2.scr.kaspersky-labs.com",
      "unexpected external origin " + origin,
    );
    console.warn("Host security software observed:", origin);
  }
  for (const file of [
    "app.js",
    "index.html",
    "sw.js",
    "manifest.webmanifest",
    "app.css",
  ]) {
    const src = fs.readFileSync("dist/" + file, "utf8");
    assert(!/supabase|netlify|kaspersky-labs/i.test(src));
  }
} catch (e) {
  console.log(
    await p
      ?.locator("body")
      .innerText({ timeout: 1000 })
      .catch(() => ""),
  );
  throw e;
} finally {
  await ctx?.close();
  fs.rmSync(profile, { recursive: true, force: true });
}
