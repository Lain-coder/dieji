import { now } from "../model";
import { checkpoint, state, type State } from "../store";
import {
  combine,
  digest,
  digestId,
  projectJournal,
  requireSync,
  verify,
  type Journal,
} from "./protocol";
import { SyncError, type Driver, type Preview } from "./contract";
import { binding } from "./providers";
export async function exchange(s: State, driver: Driver, manual = false) {
  const probe = await driver.probe(false);
  requireSync(
    probe.writable && probe.capabilities.includes("append"),
    "此连接不可写，未提交本地队列。",
  );
  const result = await driver.pull(s.meta.link?.cursor, manual);
  const incoming: Journal = {
    ...s.journal,
    changes: result.changes,
    files: {},
  };
  const merge = combine(s.journal, incoming);
  const checked = new Set<string>();
  for (const op of result.changes)
    for (const v of op.versions) {
      if (!v.data || checked.has(v.data)) continue;
      requireSync(digestId(v.data));
      requireSync(driver.blobs, "远端记录需要附件支持，请检查服务能力。");
      const data = await driver.blobs.getBlob(v.data);
      requireSync(
        (await digest(data)) === v.data,
        "同步附件校验失败，请检查文件完整性。",
      );
      merge.files[v.data] = data;
      checked.add(v.data);
    }
  projectJournal(merge, s.meta.rev, s.meta.epoch);
  const pending = new Set(s.pending);
  // A previous upload may have succeeded even if its response was lost.
  for (const op of result.changes) pending.delete(op.opId);
  const outgoing = s.journal.changes
    .filter((op) => pending.has(op.opId))
    .sort((a, b) => a.rank - b.rank);
  requireSync(
    outgoing.length === pending.size,
    "待同步队列与本地记录不一致，已暂停写入。",
  );
  const hashes = new Set(
    outgoing.flatMap((op) => op.versions.map((v) => v.data).filter(Boolean)),
  );
  if (hashes.size)
    requireSync(
      driver.blobs && probe.capabilities.includes("blobs"),
      "此服务不支持附件，未提交变更。",
    );
  for (const key of hashes)
    await driver.blobs!.putBlob(key, s.journal.files[key]);
  if (outgoing.length) {
    const receipt = await driver.append(outgoing);
    const ack = new Set(receipt.ids);
    result.cursor = receipt.cursor ?? result.cursor;
    if (outgoing.some((op) => !ack.has(op.opId)))
      throw new SyncError("部分变更未确认，将安全重试。", "retry");
  }
  return {
    journal: merge,
    cursor: result.cursor,
    received: merge.changes.length - s.journal.changes.length,
    sent: s.pending.length,
  };
}

export async function synchronize(stream: string, manual = false) {
  const run = async () => {
    const s = await state();
    requireSync(
      s?.meta.link && s.meta.stream === stream,
      "连接已经变更，请刷新。",
    );
    if (!manual && !s.meta.link.auto) return;
    const driver = binding(s.meta.link).open(s.journal);
    try {
      const result = await exchange(s, driver, manual);
      if (
        !manual &&
        !result.received &&
        !result.sent &&
        result.cursor === s.meta.link.cursor
      )
        return;
      return await checkpoint(s, result.journal, {
        ...s.meta.link,
        cursor: result.cursor,
        last: now(),
      });
    } finally {
      await driver.disconnect();
    }
  };
  if (!navigator.locks) return run();
  return navigator.locks.request(
    "dieji-sync-" + stream,
    { ifAvailable: true },
    (lock) => {
      if (!lock)
        throw new SyncError("另一个窗口正在同步，请稍后再试。", "retry");
      return run();
    },
  );
}
export async function previewPackage(
  file: File,
  local?: State,
): Promise<Preview> {
  let j: Journal;
  try {
    j = JSON.parse(await file.text());
  } catch {
    throw Error("无法解析文件，请检查同步包是否完整。");
  }
  const view = await verify(j);
  const merged = local ? combine(local.journal, j) : j;
  const result = local
    ? projectJournal(merged, local.meta.rev, local.meta.epoch)
    : view;
  return {
    journal: j,
    title: view.space.items.find((x) => x.kind === "project")!.f.title,
    count: merged.changes.length - (local?.journal.changes.length || 0),
    conflicts: result.conflicts.length,
    rev: local?.meta.rev,
  };
}
