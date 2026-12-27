import { chromium } from "playwright";
import fs from "node:fs";
import assert from "node:assert/strict";
const url =
  process.env.DIEJI_PREVIEW === "1"
    ? "http://127.0.0.1:41741/"
    : "http://127.0.0.1:41740/";
const browser = await chromium.launch({ channel: "chrome" });
const errors = [];
fs.mkdirSync("outputs", { recursive: true });
async function device(mobile = false) {
  const ctx = await browser.newContext({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1440, height: 900 },
    hasTouch: mobile,
  });
  ctx.on("weberror", (e) => errors.push(e.error().message));
  ctx.setDefaultTimeout(7500);
  // Use an origin-private directory so the test never prompts for OS-level
  // access and cannot touch a real user's directory.
  await ctx.addInitScript(() => {
    window.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle("迭记测试", {
        create: true,
      });
  });
  const p = await ctx.newPage();
  p.on("dialog", (d) => d.accept());
  await p.goto(url);
  await p.getByText("打开工作区").waitFor();
  return p;
}
const btn = (p, name) => p.getByRole("button", { name, exact: true }).first();
const close = (p) => btn(p, "关闭").click();
const sync = async (p) => {
  if (p.viewportSize().width < 800) await btn(p, "菜单").click();
  await btn(p, "数据与同步").click();
  await p.getByText("导出同步包").waitFor();
};
const file = async (p) => {
  const download = p.waitForEvent("download");
  await btn(p, "导出同步包").click();
  return JSON.parse(fs.readFileSync(await (await download).path(), "utf8"));
};
const upload = async (p, j) =>
  p.locator("dialog input[type=file]").setInputFiles({
    name: "transfer.dieji.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(j)),
  });
const save = async (p) => {
  await btn(p, "保存").click();
  await p.locator("dialog").waitFor({ state: "hidden" });
};
const edit = async (p, title, module, comment) => {
  await p.locator(".row").first().click();
  await p.getByLabel("标题", { exact: true }).fill(title);
  if (module) await p.getByLabel("模块", { exact: true }).fill(module);
  if (comment) await p.getByPlaceholder("记录进展或补充信息…").fill(comment);
  await save(p);
};
const v1 = {
  format: "dieji-1",
  scope: "local",
  rev: "old-rev",
  items: [
    {
      id: "project",
      kind: "project",
      f: { title: "迁移工作区" },
      versions: [],
      logs: [{ at: "2026-01-02T00:00:00.000Z", text: "立项" }],
    },
    {
      id: "task",
      kind: "task",
      f: { title: "整理设计规范", status: "进行中" },
      versions: [],
      logs: [{ at: "2026-01-03T00:00:00.000Z", text: "任务开始" }],
    },
    {
      id: "asset",
      kind: "asset",
      f: { title: "旧版资料", current: "v1" },
      versions: [
        {
          label: "v1",
          body: "版本一",
          url: "",
          at: "2026-01-04T00:00:00.000Z",
          file: "hello.txt",
          data: "data:application/octet-stream;base64,aGVsbG8=",
        },
      ],
      logs: [{ at: "2026-01-04T00:00:00.000Z", text: "创建资料" }],
    },
  ],
};
async function seedOld(p) {
  await p.evaluate(
    (s) =>
      new Promise((resolve, reject) => {
        // Seed v1 records before the new application opens IndexedDB.
        const r = indexedDB.open("dieji-v1-local", 1);
        r.onupgradeneeded = () => r.result.createObjectStore("workspace");
        r.onerror = () => reject(r.error);
        r.onsuccess = () => {
          const tx = r.result.transaction("workspace", "readwrite");
          const store = tx.objectStore("workspace");
          store.put(s, "active");
          store.put({ ...s, rev: "old-prev" }, "previous");
          tx.oncomplete = () => {
            r.result.close();
            localStorage.setItem("dieji:last:v1", "local");
            resolve(true);
          };
        };
      }),
    v1,
  );
}
async function db(p) {
  return p.evaluate(
    () =>
      new Promise((resolve) => {
        const req = indexedDB.open("dieji-v1-local");
        req.onsuccess = () => {
          const db = req.result,
            tx = db.transaction(["workspace", "changes", "objects", "outbox"]);
          const meta = tx.objectStore("workspace").get("meta"),
            legacy = tx.objectStore("workspace").get("active"),
            previous = tx.objectStore("workspace").get("previous"),
            ops = tx.objectStore("changes").getAll(),
            files = tx.objectStore("objects").getAll(),
            pending = tx.objectStore("outbox").count();
          tx.oncomplete = () => {
            db.close();
            resolve({
              rev: meta.result?.rev,
              stream: meta.result?.stream,
              connected: !!meta.result?.link,
              legacy: legacy.result,
              previous: previous.result,
              ops: ops.result,
              files: files.result,
              pending: pending.result,
            });
          };
        };
      }),
  );
}
async function transfer(from, to) {
  const files = await from.evaluate(async () => {
    const dir = await window.showDirectoryPicker(),
      result = [];
    for await (const [name, h] of dir.entries())
      result.push([name, await (await h.getFile()).text()]);
    return result;
  });
  await to.evaluate(async (files) => {
    const d = await window.showDirectoryPicker();
    for (const [name, raw] of files) {
      const f = await d.getFileHandle(name, { create: true });
      const w = await f.createWritable();
      await w.write(raw);
      await w.close();
    }
  }, files);
}
let p;
try {
  const ctx = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  ctx.setDefaultTimeout(7500);
  ctx.on("weberror", (e) => errors.push(e.error().message));
  p = await ctx.newPage();
  p.on("dialog", (d) => d.accept());
  await p.goto(url + "manifest.webmanifest");
  await seedOld(p);
  // Simulate a failed queue write in the same transaction as initial migration.
  await p.addInitScript(() => {
    if (sessionStorage.getItem("fault-once")) return;
    sessionStorage.setItem("fault-once", "1");
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.name === "outbox")
        throw new DOMException("test quota", "QuotaExceededError");
      return put.apply(this, args);
    };
  });
  await p.goto(url);
  await btn(p, "导出迁移前的原始数据").waitFor();
  const failed = await db(p);
  assert.deepEqual(failed.legacy, v1);
  assert.equal(failed.files.length + failed.ops.length + failed.pending, 0);
  const original = p.waitForEvent("download");
  await btn(p, "导出迁移前的原始数据").click();
  assert.deepEqual(
    JSON.parse(fs.readFileSync(await (await original).path(), "utf8")),
    v1,
  );
  await p.reload();
  await p.getByText("当前任务").waitFor();
  const initial = await db(p);
  assert.deepEqual(initial.legacy, v1);
  assert.equal(initial.previous.rev, "old-prev");
  assert.equal(initial.pending, 3);
  assert.equal(initial.files.length, 1);
  assert(!JSON.stringify(initial.ops).includes("base64"));
  await sync(p);
  const first = await file(p);
  await p.screenshot({ path: "outputs/sync-local.png" });
  await close(p);
  // File exchange remains available in browsers without a directory picker.
  await p.evaluate(() => {
    Object.defineProperty(window, "showDirectoryPicker", {
      configurable: true,
      value: undefined,
    });
  });
  await sync(p);
  assert.equal(await btn(p, "选择文件夹并测试").count(), 0);
  assert.deepEqual(await file(p), first);
  await close(p);
  console.log(
    "PASS v1 migration, preserved backup, separate attachment object and atomic queue",
  );
  const b = await device(true);
  await btn(b, "从其他设备加入").click();
  await upload(b, first);
  await btn(b, "加入项目").click();
  await b.getByText("当前任务").waitFor();
  await b.context().setOffline(true);
  await edit(b, "手机端修改", "交互", "来自手机");
  await sync(b);
  const phone = await file(b);
  await close(b);
  await edit(p, "电脑端修改", "", "来自电脑");
  await sync(p);
  await upload(p, phone);
  await btn(p, "确认合并").click();
  await p.getByText("需要处理", { exact: false }).first().waitFor();
  await p.screenshot({ path: "outputs/sync-conflict.png" });
  await close(p);
  await p.getByText("待处理冲突", { exact: true }).first().click();
  await p.getByText("需要处理", { exact: false }).first().waitFor();
  assert.equal(await p.getByLabel("标题", { exact: true }).count(), 0);
  await p.locator(".choiceValue").filter({ hasText: "手机端修改" }).click();
  await p.getByText("已记录选择", { exact: false }).waitFor();
  const merged = await file(p);
  await upload(p, phone);
  await btn(p, "已是最新").waitFor();
  await close(p);
  await p.getByText("手机端修改", { exact: true }).waitFor();
  await p.locator(".row").first().click();
  assert.equal(
    await p.getByLabel("模块", { exact: true }).inputValue(),
    "交互",
  );
  await p.getByText("来自电脑", { exact: true }).waitFor();
  await p.getByText("来自手机", { exact: true }).waitFor();
  await close(p);
  await sync(b);
  await upload(b, merged);
  await btn(b, "确认合并").click();
  await b.getByText("已导入并保存到本机。").waitFor();
  assert(
    await b
      .locator("dialog")
      .evaluate((d) => d.scrollWidth <= d.clientWidth + 1),
  );
  await b.screenshot({ path: "outputs/sync-mobile.png" });
  const old = await db(b);
  await upload(b, { ...merged, stream: "foreign" });
  await b.getByText(/不能合并/).waitFor();
  assert.deepEqual(await db(b), old);
  const corrupt = structuredClone(merged);
  corrupt.files[Object.keys(merged.files)[0]] = "damaged";
  await upload(b, corrupt);
  await b.getByText(/附件校验失败/).waitFor();
  assert.deepEqual(await db(b), old);
  await close(b);
  await b.reload();
  await b.getByText("手机端修改", { exact: true }).waitFor();
  console.log(
    "PASS two browser profiles, offline merge, resolution, repeat import and rejection without writes",
  );
  await b.context().setOffline(false);
  p = b;
  await sync(p);
  await btn(p, "选择文件夹并测试").click();
  await btn(p, "连接此文件夹").click();
  await btn(p, "立即同步").click();
  await p.getByText("已核对同步内容。").waitFor();
  assert.equal((await db(p)).pending, 0);
  await p.screenshot({ path: "outputs/sync-directory.png" });
  await p.getByLabel("在工作区前台自动同步").check();
  await p.waitForFunction(
    () => !document.querySelector(".sync input[type=checkbox]")?.disabled,
  );
  await close(p);
  await edit(p, "文件夹自动写入", "", "第二次");
  await p.locator("header .save").filter({ hasText: "待写入 1 条" }).waitFor();
  await p.locator("header .save").filter({ hasText: "已写入文件夹" }).waitFor();
  assert.equal((await db(p)).pending, 0);
  const inventory = await p.evaluate(async () => {
    const d = await window.showDirectoryPicker(),
      names = [];
    for await (const n of d.keys()) names.push(n);
    return names;
  });
  assert.equal(
    inventory.filter((n) => n.startsWith("op_")).length,
    (await db(p)).ops.length,
  );
  assert.equal(inventory.filter((n) => n.startsWith("blob_")).length, 1);
  assert(!inventory.some((n) => n.endsWith(".tmp")));
  await sync(p);
  await p.getByLabel("在工作区前台自动同步").uncheck();
  await p.waitForFunction(
    () => !document.querySelector(".sync input[type=checkbox]")?.disabled,
  );
  await close(p);
  const c = await device();
  await transfer(p, c);
  await btn(c, "从其他设备加入").click();
  await btn(c, "选择已有文件夹").click();
  await btn(c, "加入项目").click();
  await c.getByText("文件夹自动写入", { exact: true }).waitFor();
  assert.equal((await db(c)).pending, 0);
  await edit(c, "另一台设备的修改", "资料整理", "远端补充说明");
  await sync(c);
  await btn(c, "立即同步").click();
  await c.getByText("已核对同步内容。").waitFor();
  await transfer(c, p);
  await sync(p);
  await btn(p, "立即同步").click();
  await p.getByText("已核对同步内容。").waitFor();
  await close(p);
  await p.getByText("另一台设备的修改", { exact: true }).waitFor();
  assert.equal((await db(p)).pending, 0);
  assert.equal((await db(p)).ops.length, (await db(c)).ops.length);
  await close(c);
  await btn(c, "数据与备份").click();
  const dl = c.waitForEvent("download");
  await btn(c, "导出 JSON 备份").click();
  const backup = JSON.parse(fs.readFileSync(await (await dl).path(), "utf8"));
  assert.equal(backup.format, "dieji-1");
  assert.equal(
    backup.items.find((x) => x.kind === "asset").versions[0].data,
    v1.items[2].versions[0].data,
  );
  assert(!JSON.stringify(backup).includes("迭记测试"));
  await upload(c, backup);
  await btn(c, "确认恢复").click();
  await c.getByText("当前任务").waitFor();
  const restored = await db(c);
  assert.notEqual(restored.stream, old.stream);
  assert.equal(restored.connected, false);
  assert.deepEqual(restored.previous.items, backup.items);
  console.log(
    "PASS direct folder join, peer pull without echo, restore disconnected on independent branch",
  );
  await edit(p, "待同步任务", "", "保留在本地");
  const prior = await db(p);
  assert.equal(prior.pending, 1);
  // A revoked permission cannot advance the cursor or drop pending edits.
  await p.evaluate(() => {
    const proto = FileSystemDirectoryHandle.prototype;
    const previous = Object.getOwnPropertyDescriptor(
      proto,
      "requestPermission",
    );
    Object.defineProperty(proto, "requestPermission", {
      configurable: true,
      value: async () => "denied",
    });
    window.restorePermission = () => {
      if (previous) Object.defineProperty(proto, "requestPermission", previous);
      else delete proto.requestPermission;
    };
  });
  await sync(p);
  await btn(p, "立即同步").click();
  await p.getByText(/未取得文件夹读写权限/).waitFor();
  assert.deepEqual(await db(p), prior);
  await close(p);
  await p.evaluate(() => window.restorePermission());
  console.log(
    "PASS file exchange without directory API and denied permission with pending changes",
  );
  await p.evaluate(
    async (name) => {
      await (await window.showDirectoryPicker()).removeEntry(name);
    },
    inventory.find((n) => n.startsWith("op_")),
  );
  await sync(p);
  await btn(p, "立即同步").click();
  await p.getByText(/已同步文件缺失/).waitFor();
  assert.deepEqual(await db(p), prior);
  await btn(p, "断开").click();
  await p.getByText("已断开，文件未删除。").waitFor();
  assert.equal((await db(p)).connected, false);
  assert.deepEqual(errors, []);
  console.log(
    "PASS browser filesystem probe, manual and automatic writes, missing-file safety, disconnect",
  );
} catch (e) {
  console.error(
    await p
      ?.locator("body")
      .innerText({ timeout: 1000 })
      .catch(() => ""),
  );
  throw e;
} finally {
  await browser.close();
}
