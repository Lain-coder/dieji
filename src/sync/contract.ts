import type { Change, Journal } from "./protocol";
export type Capability =
  | "append"
  | "blobs"
  | "incrementalRead"
  | "conditionalWrite"
  | "push"
  | "serverRoles";
export interface Probe {
  label: string;
  writable: boolean;
  capabilities: Capability[];
}
export interface ProviderConfig {
  directory: { handle: FileSystemDirectoryHandle };
}
export type Connection = {
  [K in keyof ProviderConfig]: {
    kind: K;
    auto: boolean;
    cursor?: string;
    last?: string;
  } & ProviderConfig[K];
}[keyof ProviderConfig];
export type Preview = {
  journal: Journal;
  connection?: Connection;
  title: string;
  count: number;
  conflicts: number;
  rev?: string;
};
export interface BlobStore {
  getBlob(key: string): Promise<string>;
  putBlob(key: string, data: string): Promise<void>;
}
export interface Driver {
  probe(scratch: boolean): Promise<Probe>;
  pull(
    cursor?: string,
    checkAll?: boolean,
  ): Promise<{ changes: Change[]; cursor: string }>;
  append(ops: Change[]): Promise<{ ids: string[]; cursor?: string }>;
  readonly blobs?: BlobStore;
  disconnect(): Promise<void>;
}
export type VersionedObjects = {
  probe(scratch: boolean): Promise<Probe>;
  disconnect(): Promise<void>;
  read(key: string): Promise<{ bytes: Blob; revision: string } | null>;
  put(
    key: string,
    bytes: Blob,
    condition: { absent: true } | { match: string },
  ): Promise<string>;
};
export class SyncError extends Error {
  constructor(
    message: string,
    public reason: "retry" | "auth" | "quota" | "conflict" | "invalid",
    public retryAfter?: number,
  ) {
    super(message);
  }
}
export function problem(e: unknown) {
  if (e instanceof DOMException) {
    if (e.name === "NotAllowedError" || e.name === "SecurityError")
      return new SyncError("请重新授权文件夹读写权限。", "auth");
    if (e.name === "NotFoundError")
      return new SyncError("文件夹或文件已移走。请检查位置后重试。", "invalid");
    if (e.name === "QuotaExceededError")
      return new SyncError("空间不足，请先导出备份并释放空间。", "quota");
    if (e.name === "AbortError")
      return new SyncError("操作已取消。", "invalid");
  }
  return e instanceof SyncError
    ? e
    : new SyncError(
        e instanceof Error ? e.message : "连接失败，请检查服务。",
        "invalid",
      );
}
