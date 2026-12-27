import { build } from "esbuild";
import assert from "node:assert/strict";
const result = await build({
  stdin: {
    contents:
      'export * from "./src/sync/protocol";export * from "./src/sync/drivers";export * from "./src/model";export * from "./src/store";export * from "./src/sync/objects";export * from "./src/sync/contract"',
    resolveDir: process.cwd(),
  },
  bundle: true,
  platform: "browser",
  format: "iife",
  globalName: "Dieji",
  write: false,
});
const code = result.outputFiles[0].text;
const {
  create,
  item,
  seed,
  changesFor,
  combine,
  verify,
  projectJournal,
  resolution,
  id,
  exchange,
  digest,
  now,
  ObjectFeed,
  SyncError,
} = Function(code + ";return Dieji")();
const start = create("旧版项目");
const task = item("task", "同步测试", {
  module: "第一版",
  start: "2026-10-01",
  end: "2026-10-31",
});
const version = (label, value) => ({
  label,
  body: value,
  url: "",
  at: now(),
  file: "x.txt",
  data: "data:application/octet-stream;base64," + btoa(value),
});
const asset = item("asset", "流程图", { current: "v1" });
asset.versions = [version("v1", "initial")];
const note = item("note", "会议", {
  status: "讨论中",
  task: task.id,
  assets: asset.id,
});
start.items.push(task, asset, note);
const initial = await seed(start, "first");
const replay = (j) => projectJournal(j, "rev", "epoch");
const record = (s, x) => s.items.find((i) => i.id === x.id);
const edit = async (j, name, fn) => {
  const base = replay(j),
    next = structuredClone(base.space);
  fn(next);
  const change = await changesFor(next, name, base);
  return combine(j, { ...j, ...change });
};
const a = await edit(initial, "device-a", (s) => {
  const t = record(s, task);
  t.f.module = "模块甲";
  t.f.status = "进行中";
  t.logs.unshift({ at: now(), text: "甲的评论", comment: true });
});
const b = await edit(initial, "device-b", (s) => {
  const t = record(s, task);
  t.f.module = "模块乙";
  t.f.title = "重命名";
  t.logs.unshift({ at: now(), text: "乙的评论", comment: true });
});
const joined = combine(a, b),
  v = replay(joined);
assert.deepEqual(v.space, replay(combine(b, a)).space);
assert.deepEqual(
  v.space,
  replay({ ...joined, changes: joined.changes.toReversed() }).space,
);
assert.deepEqual(v.space, replay(combine(joined, a)).space);
assert.equal(v.conflicts.length, 1);
assert.equal(v.conflicts[0].group, "module");
assert.equal(record(v.space, task).f.status, "进行中");
assert.equal(record(v.space, task).f.title, "重命名");
assert.equal(record(v.space, task).logs.filter((l) => l.comment).length, 2);
const pick = (view, name) =>
  resolution(
    view,
    "resolver",
    task.id,
    "module",
    view.conflicts[0].options.find((o) => o.device === name).id,
  );
const solved = { ...joined, changes: [...joined.changes, pick(v, "device-a")] };
assert.equal(replay(combine(solved, b)).conflicts.length, 0);
assert.equal(record(replay(solved).space, task).f.module, "模块甲");
const split = { ...joined, changes: [...solved.changes, pick(v, "device-b")] };
assert.equal(replay(split).conflicts.length, 1);
const archived = await edit(initial, "device-c", (s) => {
  record(s, task).f.archived = "是";
});
assert.equal(replay(combine(archived, b)).conflicts[0].group, "archived");
const missing = {
  ...a,
  changes: a.changes.filter((op) => op.entity !== task.id || !op.create),
};
await assert.rejects(verify(missing));
const forged = structuredClone(a);
forged.changes[0].device = "other";
assert.throws(() => combine(a, forged));
assert.throws(() => combine(a, { ...b, stream: id() }));
await assert.rejects(seed(create("示例", "", true), "demo"));
const altered = structuredClone(a);
altered.files[Object.keys(a.files)[0]] = "changed";
await assert.rejects(verify(altered));
console.log(
  "PASS causal replay, offline edits, duplicate/reordered delivery, conflicts, invalid inputs",
);
const confirm = async (name, by = name) =>
  edit(initial, name, (s) => {
    const file = record(s, asset);
    file.versions.unshift(version("v2", name));
    file.f.current = "v2";
    const n = record(s, note);
    n.f = { ...n.f, by, status: "已确认", body: "决定" + by };
    n.logs.unshift({
      at: now(),
      text: "确认",
      decision: { ...n.f },
      snaps: [{ id: asset.id, title: "流程图", label: "v2" }],
    });
  });
const matching = combine(
  await confirm("A", "same"),
  await confirm("B", "same"),
);
const sameText = replay(matching);
const evidence = sameText.conflicts.find((c) => c.group === "decision");
assert.equal(evidence.options.length, 2);
for (const choice of evidence.options) {
  const selected = resolution(
    sameText,
    "resolver",
    note.id,
    "decision",
    choice.id,
  );
  const data = replay({
    ...matching,
    changes: [...matching.changes, selected],
  }).space;
  const snap = record(data, note).logs.find((l) => l.decision).snaps[0];
  assert.equal(
    record(data, asset).versions.find((v) => v.label === snap.label).body,
    choice.device,
  );
}
const versions = combine(await confirm("A"), await confirm("B"));
const m = await verify(versions);
assert.equal(m.conflicts.length, 2);
assert.equal(record(m.space, asset).versions.length, 3);
for (const l of record(m.space, note).logs.filter((l) => l.decision)) {
  const ref = l.snaps[0];
  assert.equal(
    record(m.space, asset).versions.find((v) => v.label === ref.label).body,
    l.decision.by,
  );
}
const detached = m.conflicts.find((x) => x.group === "decision");
const op = resolution(
  m,
  "local",
  note.id,
  detached.group,
  detached.options[1].id,
);
const ready = replay({ ...versions, changes: [...versions.changes, op] });
assert.equal(record(ready.space, note).f.by, detached.options[1].value.by);
assert.equal(ready.conflicts.length, 1);
const remaining = { ...versions, changes: [...versions.changes, op] };
await assert.rejects(
  edit(remaining, "resolver", (s) => {
    const decision = record(s, note);
    decision.f.body = "根据有冲突的版本作出新决策";
    decision.logs.unshift({
      at: now(),
      text: "确认",
      decision: { ...decision.f },
      snaps: [
        { id: asset.id, title: "流程图", label: record(s, asset).f.current },
      ],
    });
  }),
  /关联资料仍有同步冲突/,
);
console.log(
  "PASS same-name attachments, immutable confirmation references, decision conflict",
);
const current = {
  journal: a,
  view: replay(a),
  meta: { rev: "r", epoch: "e" },
  pending: a.changes.map((op) => op.opId),
};
const events = [];
const driver = {
  async probe() {
    return { writable: true, capabilities: ["append", "blobs"] };
  },
  async pull() {
    return { changes: b.changes, cursor: "next" };
  },
  blobs: {
    async getBlob(k) {
      return b.files[k];
    },
    async putBlob(k, value) {
      assert.equal(k, await digest(value));
      events.push("blob");
    },
  },
  async append(ops) {
    events.push("append");
    return { ids: ops.map((op) => op.opId) };
  },
};
await exchange(current, {
  ...driver,
  pull: async () => ({ changes: [], cursor: "" }),
});
assert.deepEqual(events, ["blob", "append"]);
events.length = 0;
const out = await exchange(current, driver);
assert.deepEqual(events, ["append"]);
assert.equal(out.received, 1);
assert.equal(out.cursor, "next");
assert.deepEqual(replay(out.journal).space, v.space);
await assert.rejects(
  exchange(current, { ...driver, append: async () => ({ ids: [] }) }),
  /未确认/,
);
await assert.rejects(
  exchange(current, { ...driver, probe: async () => ({ writable: false }) }),
  /不可写/,
);
await assert.rejects(
  exchange(current, {
    ...driver,
    blobs: { ...driver.blobs, getBlob: async () => "wrong" },
  }),
  /校验/,
);
assert.equal(current.pending.length, a.changes.length);
console.log(
  "PASS attachment-first writes, acknowledgements, read-only and retry safeguards",
);

class MemoryObjects {
  rows = new Map();
  async probe() {
    return {
      writable: true,
      label: "Test",
      capabilities: ["conditionalWrite"],
    };
  }
  async read(key) {
    return this.rows.get(key) || null;
  }
  async put(key, bytes, condition) {
    const prev = this.rows.get(key);
    if (condition.absent ? prev : prev?.revision !== condition.match)
      throw new SyncError("412", "conflict");
    const revision = id();
    this.rows.set(key, { revision, bytes });
    return revision;
  }
  async disconnect() {}
}
const backend = new MemoryObjects();
const client = () => new ObjectFeed(backend, initial);
const genesis = await exchange(
  { ...current, journal: initial, pending: initial.changes.map((o) => o.opId) },
  client(),
);
const left = client(),
  right = client();
await left.pull(genesis.cursor);
await right.pull(genesis.cursor);
const next = await left.append([a.changes.at(-1)]);
await assert.rejects(
  right.append([b.changes.at(-1)]),
  (e) => e.reason === "retry",
);
await assert.rejects(right.append([b.changes.at(-1)]), /先读取/);
assert.deepEqual((await right.pull(genesis.cursor)).changes, [
  a.changes.at(-1),
]);
const final = await right.append([b.changes.at(-1)]);
assert.equal((await left.pull(next.cursor)).changes.length, 1);
const replayed = await exchange(current, client());
assert.deepEqual(replay(replayed.journal).space, v.space);
assert.equal(replayed.cursor, final.cursor);
assert.equal((await client().pull(final.cursor)).changes.length, 0);
const missingCursor = "0".repeat(64);
await assert.rejects(client().pull(missingCursor), /回退/);
const unsafe = new ObjectFeed(
  { ...backend, probe: async () => ({ writable: true, capabilities: [] }) },
  initial,
);
await assert.rejects(unsafe.probe(true), /条件写入/);
console.log(
  "PASS conditional object storage, racing peers, re-pull, lost acknowledgements and rollback",
);
