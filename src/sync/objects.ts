import {
  type Driver,
  type Probe,
  type VersionedObjects,
  SyncError,
} from "./contract";
import {
  digest,
  digestId,
  requireSync,
  type Journal,
  type Change,
} from "./protocol";

// Transport-neutral adapter. A provider must reject failed preconditions with
// SyncError('…','conflict'). Never advance past another writer without a pull.
export class ObjectFeed implements Driver {
  readonly blobs = this;
  private revision?: string;
  private head?: string;
  private path: string;
  constructor(
    private objects: VersionedObjects,
    private scope: Pick<Journal, "stream" | "project">,
  ) {
    requireSync(
      [scope.project, scope.stream].every((s) => /^[A-Za-z0-9-]+$/.test(s)),
    );
    this.path = "dieji/" + scope.project + "/" + scope.stream + "/";
  }
  async probe(scratch: boolean): Promise<Probe> {
    const tested = await this.objects.probe(scratch);
    requireSync(
      tested.capabilities.includes("conditionalWrite"),
      "此服务不保证条件写入，不能启用双向同步。",
    );
    return {
      ...tested,
      capabilities: ["blobs", "append", "conditionalWrite", "incrementalRead"],
    };
  }
  private async readBody(kind: "batch" | "blob", key: string) {
    requireSync(digestId(key));
    const file = await this.objects.read(this.path + kind + "/" + key);
    if (!file) throw new SyncError("引用的同步文件尚未到达。", "retry");
    const data = await file.bytes.text();
    requireSync((await digest(data)) === key, "对象校验失败，已停止同步。");
    return data;
  }
  private async immutable(kind: "batch" | "blob", key: string, data: string) {
    requireSync((await digest(data)) === key);
    try {
      await this.objects.put(this.path + kind + "/" + key, new Blob([data]), {
        absent: true,
      });
    } catch (e) {
      if (!(e instanceof SyncError && e.reason === "conflict")) throw e;
      requireSync(
        (await this.readBody(kind, key)) === data,
        "已有对象内容不一致。",
      );
    }
  }
  getBlob(key: string) {
    return this.readBody("blob", key);
  }
  putBlob(key: string, data: string) {
    return this.immutable("blob", key, data);
  }
  async pull(cursor = "", checkAll = false) {
    const pointer = await this.objects.read(this.path + "head");
    const head = pointer ? await pointer.bytes.text() : "";
    requireSync(
      !pointer ||
        (digestId(head) && pointer.revision && pointer.revision !== "*"),
      "无效的对象版本或项目索引。",
    );
    this.revision = pointer?.revision;
    this.head = head;
    const seen = new Set<string>(),
      changes: Change[] = [];
    let current = head;
    while (current && (checkAll || current !== cursor)) {
      requireSync(!seen.has(current), "同步索引循环引用。");
      seen.add(current);
      const page = JSON.parse(await this.readBody("batch", current));
      requireSync(
        page.format === "dieji-batch-1" &&
          page.stream === this.scope.stream &&
          page.project === this.scope.project &&
          Array.isArray(page.changes) &&
          (page.parent === "" || digestId(page.parent)),
      );
      changes.push(...page.changes);
      current = page.parent;
    }
    requireSync(
      !cursor || current === cursor || seen.has(cursor),
      "同步索引已回退或丢失，已暂停写入。",
    );
    return { changes, cursor: head };
  }
  async append(changes: Change[]) {
    requireSync(this.head !== undefined, "写入前必须先读取远端索引。");
    const body = JSON.stringify({
      format: "dieji-batch-1",
      project: this.scope.project,
      stream: this.scope.stream,
      parent: this.head,
      changes,
    });
    const key = await digest(body);
    await this.immutable("batch", key, body);
    const condition = this.revision
      ? { match: this.revision }
      : { absent: true as const };
    try {
      this.revision = await this.objects.put(
        this.path + "head",
        new Blob([key]),
        condition,
      );
    } catch (e) {
      this.head = undefined;
      if (e instanceof SyncError && e.reason === "conflict")
        throw new SyncError("另一台设备已更新，需拉取后重试。", "retry");
      throw e;
    }
    this.head = key;
    return { ids: changes.map((x) => x.opId), cursor: key };
  }
  async disconnect() {
    this.head = undefined;
    this.revision = undefined;
    await this.objects.disconnect();
  }
}
