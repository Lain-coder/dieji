import { id, validate, type Space } from "./model";
import {
  changesFor,
  combine,
  projectJournal,
  requireSync,
  resolution,
  seed,
  verify,
  type Change,
  type Journal,
  type View,
} from "./sync/protocol";
import type { Connection } from "./sync/contract";
type Scope = Space["scope"];
type Metadata = {
  rev: string;
  epoch: string;
  project: string;
  stream: string;
  device: string;
  link?: Connection;
};
export type State = {
  meta: Metadata;
  journal: Journal;
  view: View;
  pending: string[];
};
const stores = ["workspace", "changes", "objects", "outbox"];
const connections = new Map<Scope, Promise<IDBDatabase>>();
async function connect(scope: Scope) {
  if (!connections.has(scope))
    connections.set(
      scope,
      new Promise<IDBDatabase>((resolve, reject) => {
        let blocked = false;
        const req = indexedDB.open(
          "dieji-v1-" + scope,
          scope === "demo" ? 1 : 2,
        );
        req.onupgradeneeded = () => {
          for (const name of scope === "demo" ? ["workspace"] : stores)
            if (!req.result.objectStoreNames.contains(name))
              req.result.createObjectStore(name);
        };
        req.onsuccess = () => {
          const db = req.result;
          if (blocked) {
            db.close();
            return;
          }
          db.onversionchange = () => {
            db.close();
            connections.delete(scope);
          };
          resolve(db);
        };
        req.onerror = () => reject(req.error);
        req.onblocked = () => {
          blocked = true;
          reject(Error("旧版迭记仍在运行，请保存并关闭其他窗口后刷新。"));
        };
      }),
    );
  try {
    return await connections.get(scope)!;
  } catch (e) {
    connections.delete(scope);
    throw e;
  }
}
function request<T>(r: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}
function finished(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(tx.error || Error("另一个窗口已更新，请重新载入后重试"));
  });
}
const notice =
  typeof window === "undefined" || typeof BroadcastChannel === "undefined"
    ? undefined
    : new BroadcastChannel("dieji-local-sync-v1");
export function subscribe(fn: () => void) {
  notice?.addEventListener("message", fn);
  return () => notice?.removeEventListener("message", fn);
}
async function legacy(scope: Scope, key: string): Promise<Space | undefined> {
  const db = await connect(scope);
  const saved: Space | undefined = await request(
    db.transaction("workspace").objectStore("workspace").get(key),
  );
  return saved && validate(saved, scope);
}
export async function recoveryCopy() {
  const db = await connect("local");
  const raw = await request(
    db.transaction("workspace").objectStore("workspace").get("active"),
  );
  requireSync(raw, "此浏览器没有迁移前的本地记录。");
  return raw as Space;
}
// Treat published views as immutable. Check the revision before reusing a
// projection, including after other tabs or installed windows have committed.
let cached: State | undefined;
export async function state(): Promise<State | undefined> {
  const db = await connect("local");
  if (cached) {
    const head = await request<Metadata | undefined>(
      db.transaction("workspace").objectStore("workspace").get("meta"),
    );
    if (head && cached?.meta.rev === head.rev) return cached;
  }
  const tx = db.transaction(stores);
  const [meta, changes, keys, data, pending] = await Promise.all([
    request<Metadata | undefined>(tx.objectStore("workspace").get("meta")),
    request<Change[]>(tx.objectStore("changes").getAll()),
    request(tx.objectStore("objects").getAllKeys()),
    request(tx.objectStore("objects").getAll()),
    request(tx.objectStore("outbox").getAllKeys()),
  ]);
  if (!meta) {
    const old = await legacy("local", "active");
    if (!old) return;
    // Keep the v1 active value untouched as a recovery copy. Concurrent first
    // launches race only at the final compare-and-swap, never during hashing.
    const device = id();
    const j = await seed(old, device);
    try {
      await commit(undefined, j, device, undefined, "replace", undefined, old);
    } catch (e) {
      if (
        !(await request(
          db.transaction("workspace").objectStore("workspace").get("meta"),
        ))
      )
        throw e;
    }
    return state();
  }
  const journal: Journal = {
    format: "dieji-sync-1",
    project: meta.project,
    stream: meta.stream,
    changes,
    files: Object.fromEntries(keys.map((k, i) => [String(k), data[i]])),
  };
  cached = {
    meta,
    journal,
    view: projectJournal(journal, meta.rev, meta.epoch),
    pending: pending.map(String),
  };
  return cached;
}
export async function read(scope: Scope, key = "active") {
  if (scope === "demo" || key === "previous") return legacy(scope, key);
  return (await state())?.view.space;
}

const stale = "项目在其他窗口中已更新，请重新载入后重试";
function expected(s: State | undefined, rev?: string) {
  requireSync(s?.meta.rev === rev, stale);
}
// Never await network, file or crypto work inside the transaction. A single
// revision guards operation inserts, attachment references, receipts and cursor.
async function commit(
  before: State | undefined,
  j: Journal,
  device: string,
  link: Connection | undefined,
  mode: "append" | "replace" | "receipt" | "disconnect",
  previous?: Space,
  migrating?: Space,
) {
  const meta: Metadata = {
    project: j.project,
    stream: j.stream,
    device,
    link,
    rev: migrating?.rev || id(),
    epoch: mode === "replace" ? migrating?.epoch || id() : before!.meta.epoch,
  };
  const view = projectJournal(j, meta.rev, meta.epoch);
  const known = mode === "replace" ? undefined : before?.journal;
  const oldIds = new Set(known?.changes.map((op) => op.opId));
  const acknowledged =
    mode === "receipt" || (mode === "replace" && !!link?.cursor);
  const pending = new Set(
    mode === "replace" || acknowledged ? [] : before?.pending,
  );
  const db = await connect("local");
  const tx = db.transaction(stores, "readwrite"),
    done = finished(tx);
  const ws = tx.objectStore("workspace"),
    ops = tx.objectStore("changes"),
    objects = tx.objectStore("objects"),
    queue = tx.objectStore("outbox");
  let failure: unknown;
  const req = ws.get("meta");
  req.onsuccess = () => {
    try {
      requireSync(req.result?.rev === before?.meta.rev, stale);
      if (mode === "replace") {
        ops.clear();
        objects.clear();
        queue.clear();
      }
      if (previous) ws.put(previous, "previous");
      for (const [key, value] of Object.entries(j.files))
        if (!known?.files[key]) objects.add(value, key);
      for (const op of j.changes) {
        if (!oldIds.has(op.opId)) ops.add(op, op.opId);
        if (!acknowledged && (mode === "disconnect" || !oldIds.has(op.opId))) {
          queue.put(true, op.opId);
          pending.add(op.opId);
        }
      }
      if (acknowledged) queue.clear();
      ws.put(meta, "meta");
    } catch (e) {
      failure = e;
      tx.abort();
    }
  };
  try {
    await done;
  } catch (e) {
    throw failure || e;
  }
  cached = { meta, journal: j, view, pending: [...pending] };
  notice?.postMessage(meta.rev);
  return view.space;
}
export async function write(next: Space, rev?: string, backup = false) {
  validate(next, next.scope);
  if (next.scope === "demo") {
    const data = {
      ...next,
      epoch: backup || !rev ? id() : next.epoch,
      rev: id(),
    };
    const db = await connect("demo"),
      tx = db.transaction("workspace", "readwrite"),
      done = finished(tx);
    const store = tx.objectStore("workspace"),
      req = store.get("active");
    req.onsuccess = () => {
      if (req.result?.rev !== rev) {
        tx.abort();
        return;
      }
      if (backup && req.result) store.put(req.result, "previous");
      store.put(data, "active");
    };
    await done;
    return data;
  }
  const before = await state();
  expected(before, rev);
  const device = before?.meta.device || id();
  if (backup || !before) {
    requireSync(
      !before?.view.conflicts.length,
      "请先处理同步冲突后再恢复。需要保留所有分支时请导出同步包。",
    );
    const j = await seed(next, device);
    return commit(before, j, device, undefined, "replace", before?.view.space);
  }
  const patch = await changesFor(next, device, before.view);
  const j = combine(before.journal, { ...before.journal, ...patch });
  return commit(before, j, device, before.meta.link, "append");
}
export async function importJournal(
  j: Journal,
  rev?: string,
  connection?: Connection,
) {
  await verify(j);
  const s = await state();
  expected(s, rev);
  if (!s)
    return commit(
      undefined,
      combine({ ...j, changes: [] }, j),
      id(),
      connection,
      "replace",
    );
  const merged = combine(s.journal, j);
  if (merged.changes.length === s.journal.changes.length) return s.view.space;
  return commit(s, merged, s.meta.device, s.meta.link, "append");
}
export async function resolveConflict(
  rev: string,
  entity: string,
  group: string,
  choice: string,
) {
  const s = await state();
  expected(s, rev);
  requireSync(s);
  const op = resolution(s.view, s.meta.device, entity, group, choice);
  return commit(
    s,
    { ...s.journal, changes: [...s.journal.changes, op] },
    s.meta.device,
    s.meta.link,
    "append",
  );
}
export function checkpoint(s: State, j: Journal, link: Connection) {
  return commit(s, j, s.meta.device, link, "receipt");
}
export async function disconnect(rev: string) {
  const s = await state();
  expected(s, rev);
  requireSync(s);
  return commit(s, s.journal, s.meta.device, undefined, "disconnect");
}
export async function configure(rev: string, link: Connection) {
  const s = await state();
  expected(s, rev);
  requireSync(s);
  return commit(s, s.journal, s.meta.device, link, "append");
}
