import { id, now } from "../model";
import { platform } from "../client";
import {
  requireSync,
  digest,
  digestId,
  verify,
  type Journal,
  type Change,
} from "./protocol";
import {
  SyncError,
  type Driver,
  type Probe,
  type Connection,
} from "./contract";
type Directory = FileSystemDirectoryHandle & {
  keys(): AsyncIterableIterator<string>;
  requestPermission?(opts: { mode: "readwrite" }): Promise<PermissionState>;
  queryPermission?(opts: { mode: "readwrite" }): Promise<PermissionState>;
};
type PickerWindow = Window & {
  showDirectoryPicker?: (opts: { mode: "readwrite" }) => Promise<Directory>;
};
export const supportsDirectory = () =>
  platform !== "android" &&
  typeof (window as PickerWindow).showDirectoryPicker === "function";
export async function pickDirectory() {
  const picker = (window as PickerWindow).showDirectoryPicker;
  requireSync(picker, "当前浏览器不支持文件夹授权，请使用同步包。");
  return picker.call(window, { mode: "readwrite" });
}
export async function authorize(directory: FileSystemDirectoryHandle) {
  const handle = directory as Directory;
  if (
    handle.requestPermission &&
    (await handle.requestPermission({ mode: "readwrite" })) !== "granted"
  )
    throw new SyncError("未取得文件夹读写权限。", "auth");
}
async function readText(dir: Directory, name: string) {
  const file = await (await dir.getFileHandle(name)).getFile();
  return file.text();
}
async function createText(dir: Directory, name: string, value: string) {
  const file = await dir.getFileHandle(name, { create: true });
  const existing = await file.getFile();
  if (existing.size) {
    requireSync(
      (await existing.text()) === value,
      "文件内容与同名记录不一致，已暂停写入。",
    );
    return;
  }
  const stream = await file.createWritable();
  try {
    await stream.write(value);
    await stream.close();
  } catch (e) {
    await stream.abort().catch(() => {});
    throw e;
  }
  requireSync(
    (await readText(dir, name)) === value,
    "文件回读校验失败，请重试。",
  );
}

// A dedicated directory contains immutable operations and content-addressed
// objects. The cursor inventories acknowledged names, never a device clock.
export class DirectoryDriver implements Driver {
  readonly blobs = this;
  private dir: Directory;
  private header: string;
  private names = new Set<string>();
  private entries = new Map<string, string>();
  constructor(
    handle: FileSystemDirectoryHandle,
    private j: Journal,
  ) {
    this.dir = handle as Directory;
    this.header = "dieji_" + j.project + "_" + j.stream + ".json";
  }
  private async scan() {
    this.names.clear();
    this.entries.clear();
    for await (const name of this.dir.keys()) {
      if (/^dieji-test-[a-f0-9-]{36}\.tmp$/.test(name)) continue;
      this.names.add(name);
      if (name === this.header || /^blob_[a-f0-9]{64}\.txt$/.test(name))
        continue;
      const match = /^op_([a-zA-Z0-9-]{1,128})_([0-9a-f]{64})\.json$/.exec(
        name,
      );
      requireSync(match, "请选择空的专用文件夹或同一分支的迭记目录。");
      requireSync(
        !this.entries.has(match[1]),
        "检测到同名变更副本，已停止同步。",
      );
      this.entries.set(match[1], name);
    }
    if (this.names.size) {
      requireSync(
        this.names.has(this.header),
        "项目标记缺失或属于其他项目。不会自动覆盖。",
      );
      requireSync(
        (await readText(this.dir, this.header)) === this.headerValue(),
        "项目标记不匹配。",
      );
    }
  }
  private headerValue() {
    return JSON.stringify({
      format: this.j.format,
      project: this.j.project,
      stream: this.j.stream,
    });
  }
  async probe(scratch: boolean): Promise<Probe> {
    if (
      this.dir.queryPermission &&
      (await this.dir.queryPermission({ mode: "readwrite" })) !== "granted"
    )
      throw new SyncError("需要重新授权文件夹。", "auth");
    await this.scan();
    if (scratch) {
      const token = id(),
        name = "dieji-test-" + token + ".tmp";
      await createText(this.dir, name, token);
      await this.dir.removeEntry(name);
    }
    return {
      label: this.dir.name,
      writable: true,
      capabilities: ["append", "blobs", "incrementalRead"],
    };
  }
  async pull(cursor?: string, checkAll = false) {
    const known = new Set<string>(cursor ? JSON.parse(cursor) : []);
    for (const name of known)
      requireSync(
        this.names.has(name),
        "已同步文件缺失。为避免覆盖，已暂停同步，请检查文件夹。",
      );
    if (!this.names.size) {
      await createText(this.dir, this.header, this.headerValue());
      this.names.add(this.header);
    }
    const changes: Change[] = [];
    for (const [opId, name] of this.entries) {
      if (!checkAll && known.has(name)) continue;
      const raw = await readText(this.dir, name);
      requireSync(
        name === "op_" + opId + "_" + (await digest(raw)) + ".json",
        "变更文件未下载完整或被修改，请检查文件。",
      );
      const op = JSON.parse(raw);
      requireSync(op.opId === opId);
      changes.push(op);
    }
    return { changes, cursor: JSON.stringify([...this.names].sort()) };
  }
  async append(ops: Change[]) {
    const acknowledged: string[] = [];
    for (const op of ops) {
      const raw = JSON.stringify(op),
        name = "op_" + op.opId + "_" + (await digest(raw)) + ".json";
      const existing = this.entries.get(op.opId);
      requireSync(
        !existing || existing === name,
        "同一操作的文件内容不一致，停止写入。",
      );
      if (!existing) await createText(this.dir, name, raw);
      this.names.add(name);
      acknowledged.push(op.opId);
    }
    return {
      ids: acknowledged,
      cursor: JSON.stringify([...this.names].sort()),
    };
  }
  async getBlob(key: string) {
    requireSync(digestId(key));
    return readText(this.dir, "blob_" + key + ".txt");
  }
  async putBlob(key: string, data: string) {
    requireSync(
      digestId(key) && key === (await digest(data)),
      "本机附件校验失败。",
    );
    const name = "blob_" + key + ".txt";
    if (!this.names.has(name)) await createText(this.dir, name, data);
    else
      requireSync((await this.getBlob(key)) === data, "文件夹内的附件已损坏。");
    this.names.add(name);
  }
  async disconnect() {
    this.names.clear();
    this.entries.clear();
  }
}

export async function previewDirectory() {
  const handle = await pickDirectory();
  let journal: Journal | undefined;
  for await (const name of handle.keys()) {
    const match =
      /^dieji_([A-Za-z0-9-]{1,128})_([A-Za-z0-9-]{1,128})\.json$/.exec(name);
    if (!match) continue;
    requireSync(!journal, "这个目录包含多个项目，请分别选择独立目录。");
    journal = {
      format: "dieji-sync-1",
      project: match[1],
      stream: match[2],
      changes: [],
      files: {},
    };
  }
  requireSync(journal, "未发现项目标记，请选择原设备已完成同步的文件夹。");
  const driver = new DirectoryDriver(handle, journal);
  await driver.probe(false);
  const result = await driver.pull();
  journal.changes = result.changes;
  for (const op of result.changes)
    for (const v of op.versions)
      if (v.data && !journal.files[v.data])
        journal.files[v.data] = await driver.getBlob(v.data);
  const next = await verify(journal);
  const connection: Connection = {
    kind: "directory",
    handle,
    cursor: result.cursor,
    last: now(),
    auto: false,
  };
  return {
    journal,
    connection,
    title: next.space.items.find((x) => x.kind === "project")!.f.title,
    count: journal.changes.length,
    conflicts: next.conflicts.length,
    rev: undefined,
  };
}
