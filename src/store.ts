import { id, validate, type Space } from "./model";
type Scope = Space["scope"];
const connections = new Map<Scope, Promise<IDBDatabase>>();
function connect(scope: Scope) {
  if (!connections.has(scope))
    connections.set(
      scope,
      new Promise<IDBDatabase>((resolve, reject) => {
        const req = indexedDB.open("dieji-v1-" + scope, 1);
        req.onupgradeneeded = () => req.result.createObjectStore("workspace");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
        req.onblocked = () => reject(Error("请关闭其他迭记窗口后重试"));
      }),
    );
  return connections.get(scope)!;
}
export async function read(scope: Scope, key = "active") {
  const db = await connect(scope);
  const data = await new Promise<Space | undefined>((resolve, reject) => {
    const r = db.transaction("workspace").objectStore("workspace").get(key);
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return data && validate(data, scope);
}
export async function write(next: Space, expected?: string, backup = false) {
  const data = validate(
    { ...next, epoch: backup || !expected ? id() : next.epoch, rev: id() },
    next.scope,
  );
  const db = await connect(data.scope);
  return new Promise<Space>((resolve, reject) => {
    const tx = db.transaction("workspace", "readwrite"),
      store = tx.objectStore("workspace");
    const r = store.get("active");
    tx.onabort = () =>
      reject(tx.error || Error("另一个窗口已更新，请重新载入后重试"));
    tx.oncomplete = () => resolve(data);
    r.onsuccess = () => {
      if (r.result?.rev !== expected) {
        tx.abort();
        return;
      }
      if (backup && r.result) store.put(r.result, "previous");
      store.put(data, "active");
    };
  });
}
