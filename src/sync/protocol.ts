import {
  id,
  now,
  types,
  validate,
  type Item,
  type Fields,
  type Kind,
  type EventLog,
  type Version,
  type Space,
} from "../model";

// Values carry the IDs of exactly the values observed by this writer. Concurrent
// siblings survive replay regardless of transport order or device clock skew.
export type Write = {
  replaces: string[];
  value: Fields;
  evidence?: EventLog["snaps"];
};
export type Change = {
  opId: string;
  device: string;
  entity: string;
  kind: Kind;
  rank: number;
  at: string;
  create: boolean;
  writes: Record<string, Write>;
  logs: EventLog[];
  versions: Version[];
};
export type Journal = {
  format: "dieji-sync-1";
  project: string;
  stream: string;
  changes: Change[];
  files: Record<string, string>;
};
export type Option = {
  id: string;
  device: string;
  at: string;
  value: Fields;
  evidence?: EventLog["snaps"];
};
export type Conflict = { entity: string; group: string; options: Option[] };
type Heads = Map<string, Map<string, Option[]>>;
type Labels = Map<string, Map<string, string>>;
export interface View {
  space: Space;
  conflicts: Conflict[];
  heads: Heads;
  labels: Labels;
  rank: number;
}
export function requireSync(
  value: unknown,
  msg = "同步数据损坏或版本不兼容，未写入项目",
): asserts value {
  if (!value) throw Error(msg);
}
const validId = (s: string) =>
  typeof s === "string" && /^[A-Za-z0-9-]{1,128}$/.test(s);
export const digestId = (s: string) =>
  typeof s === "string" && /^[0-9a-f]{64}$/.test(s);
export async function digest(data: string) {
  const bytes = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(data),
  );
  return Array.from(new Uint8Array(bytes), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
}
// Equality is independent of object key order. Do not stringify attachments on
// every unrelated edit, especially when a record contains a large data URL.
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (
    a === null ||
    b === null ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const left = a as Record<string, unknown>,
    right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  return (
    keys.length === Object.keys(right).length &&
    keys.every((k) => Object.hasOwn(right, k) && same(left[k], right[k]))
  );
}
const order = (a: Change, b: Change) =>
  a.rank - b.rank || (a.opId < b.opId ? -1 : a.opId > b.opId ? 1 : 0);
const groupFor = (kind: Kind, k: string) =>
  k === "archived"
    ? k
    : kind === "note"
      ? "decision"
      : kind === "task" && ["start", "end"].includes(k)
        ? "dates"
        : k;
const keyFor = (op: Change, i: number) => op.opId + "-" + i;
function reference(labels: Labels, entity: string, label: string) {
  const entry = Array.from(labels.get(entity) || []).find(
    ([, name]) => name === label,
  );
  requireSync(entry, "资料版本引用缺失，请检查同步包");
  return entry[0];
}
function display(labels: Labels, entity: string, key: string) {
  const label = labels.get(entity)?.get(key);
  requireSync(label, "尚未收到关联资料版本，请稍后重试");
  return label;
}
function groups(x: Item, labels: Labels) {
  const fields: Record<string, Fields> = Object.create(null);
  for (const [k, v] of Object.entries(x.f)) {
    const bucket = groupFor(x.kind, k);
    const group = (fields[bucket] ??= {});
    group[k] = k === "current" && v ? reference(labels, x.id, v) : v;
  }
  fields.archived ??= {};
  return fields;
}
function delta<T>(after: T[], before: T[] = []) {
  const count = after.length - before.length;
  requireSync(
    count >= 0 && same(after.slice(count), before),
    "旧版本和历史记录不可原地修改",
  );
  return after.slice(0, count);
}
export async function changesFor(next: Space, device: string, base?: View) {
  validate(next, "local");
  const before = new Map(base?.space.items.map((x) => [x.id, x]));
  const labels: Labels = new Map(base?.labels);
  const changes: Change[] = [],
    files: Record<string, string> = {};
  let rank = base?.rank || 0;
  const changed = next.items.filter((x) => !same(before.get(x.id), x));
  const retained = new Set(next.items.map((x) => x.id));
  requireSync(
    [...before.keys()].every((key) => retained.has(key)),
    "请使用归档保留原记录",
  );
  for (const x of changed) {
    requireSync(
      !base?.conflicts.some((c) => c.entity === x.id),
      "请先在「数据与同步」处理这条记录的冲突",
    );
    const prev = before.get(x.id);
    const op: Change = {
      opId: id(),
      entity: x.id,
      device,
      kind: x.kind,
      at: now(),
      rank: ++rank,
      create: !prev,
      writes: {},
      logs: delta(x.logs, prev?.logs),
      versions: [],
    };
    const names = new Map(labels.get(x.id));
    for (const v of delta(x.versions, prev?.versions)) {
      const key = keyFor(op, op.versions.length);
      names.set(key, v.label);
      const hash = v.data ? await digest(v.data) : "";
      if (hash) files[hash] = v.data;
      op.versions.push({ ...v, data: hash });
    }
    labels.set(x.id, names);
    changes.push(op);
  }
  for (const [i, x] of changed.entries()) {
    const op = changes[i],
      prev = before.get(x.id);
    const prior = prev ? groups(prev, labels) : {};
    const current = groups(x, labels);
    requireSync(
      Object.keys(prior).every((k) => Object.hasOwn(current, k)),
      "请清空字段值而非删除字段",
    );
    const heads = base?.heads.get(x.id);
    for (const [name, value] of Object.entries(current)) {
      if (!prev || !same(value, prior[name]))
        op.writes[name] = {
          value,
          replaces: (heads?.get(name) || []).map((o) => o.id),
        };
    }
    // Editing an active record and concurrently archiving it must not hide edits.
    if (!op.writes.archived)
      op.writes.archived = {
        value: current.archived,
        replaces: (heads?.get("archived") || []).map((o) => o.id),
      };
    op.logs = op.logs.map((l) => {
      const log = { ...l };
      if (!log.transition) delete log.transition;
      if (log.snaps) {
        const refs = log.snaps;
        requireSync(
          !base?.conflicts.some((c) => refs.some((s) => s.id === c.entity)),
          "关联资料仍有同步冲突，请先在「数据与同步」中核对后再确认。",
        );
        log.snaps = refs.map((s) => ({
          ...s,
          label: reference(labels, s.id, s.label),
        }));
      }
      return log;
    });
  }
  return { changes, files };
}
export async function seed(space: Space, device: string): Promise<Journal> {
  const initial = await changesFor(space, device);
  return {
    format: "dieji-sync-1",
    project: space.items.find((x) => x.kind === "project")!.id,
    stream: id(),
    ...initial,
  };
}

export function combine(a: Journal, b: Journal): Journal {
  requireSync(
    a.stream === b.stream && a.project === b.project,
    "项目或恢复分支不同，不能合并。请使用同一项目的同步包。",
  );
  const map = new Map(a.changes.map((x) => [x.opId, x]));
  for (const op of b.changes) {
    const known = map.get(op.opId);
    requireSync(
      !known || same(known, op),
      "同一操作 ID 的内容不一致，已停止合并",
    );
    if (!known) map.set(op.opId, op);
  }
  return {
    ...a,
    changes: [...map.values()].sort(order),
    files: { ...a.files, ...b.files },
  };
}
function shape(op: Change) {
  requireSync(
    validId(op.opId) &&
      validId(op.entity) &&
      validId(op.device) &&
      Number.isSafeInteger(op.rank) &&
      op.rank > 0 &&
      op.rank < Number.MAX_SAFE_INTEGER - 1 &&
      typeof op.at === "string" &&
      Number.isFinite(Date.parse(op.at)) &&
      typeof op.create === "boolean" &&
      typeof op.kind === "string" &&
      Object.hasOwn(types, op.kind) &&
      Array.isArray(op.versions) &&
      Array.isArray(op.logs) &&
      op.writes &&
      Object.getPrototypeOf(op.writes) === Object.prototype,
  );
  for (const [g, w] of Object.entries(op.writes)) {
    requireSync(
      /^[a-zA-Z][a-zA-Z0-9]*$/.test(g) &&
        !["prototype", "constructor"].includes(g) &&
        Array.isArray(w.replaces) &&
        w.value &&
        Object.getPrototypeOf(w.value) === Object.prototype,
    );
    requireSync(
      Object.entries(w.value).every(
        ([k, v]) =>
          /^[a-zA-Z][a-zA-Z0-9]*$/.test(k) &&
          !["prototype", "constructor"].includes(k) &&
          typeof v === "string" &&
          groupFor(op.kind, k) === g,
      ),
    );
    requireSync(g === "archived" || Object.keys(w.value).length);
  }
}
export function projectJournal(j: Journal, rev: string, epoch: string): View {
  requireSync(
    j?.format === "dieji-sync-1" &&
      validId(j.project) &&
      validId(j.stream) &&
      Array.isArray(j.changes) &&
      j.files &&
      Object.getPrototypeOf(j.files) === Object.prototype,
  );
  const sorted = [...j.changes].sort(order),
    seen = new Map<string, Change>();
  const items = new Map<string, Item>(),
    labels: Labels = new Map(),
    heads: Heads = new Map();
  const removed = new Set<string>(),
    conflicts: Conflict[] = [],
    used = new Set<string>();
  let rank = 0;
  for (const op of sorted) {
    shape(op);
    if (seen.has(op.opId)) {
      requireSync(same(seen.get(op.opId), op), "重复操作内容不一致");
      continue;
    }
    rank = op.rank;
    const key = op.entity;
    if (op.create) {
      requireSync(!items.has(key), "重复的记录来源，无法自动合并");
      items.set(key, { id: key, kind: op.kind, f: {}, logs: [], versions: [] });
      labels.set(key, new Map());
      heads.set(key, new Map());
    }
    const x = items.get(key);
    requireSync(x && x.kind === op.kind, "缺少初始记录，请等待完整的同步数据");
    const names = labels.get(key)!;
    const versions = op.versions.map((v, i) => {
      requireSync(
        op.kind === "asset" &&
          typeof v.label === "string" &&
          v.label.trim() &&
          typeof v.data === "string",
      );
      const ref = keyFor(op, i);
      let label = v.label;
      // Equal human labels from two independent devices never alias a snapshot.
      const existing = new Set(names.values());
      if (existing.has(label)) label += " · 副本 " + ref.slice(0, 6);
      while (existing.has(label)) label += "-";
      names.set(ref, label);
      if (v.data) {
        requireSync(
          digestId(v.data) && typeof j.files[v.data] === "string",
          "缺少附件，未应用更改",
        );
        used.add(v.data);
      }
      return { ...v, label, data: v.data ? j.files[v.data] : "" };
    });
    x.versions.unshift(...versions);
    x.logs.unshift(...op.logs);
    for (const [g, w] of Object.entries(op.writes)) {
      const choices = heads.get(key)!.get(g) || [];
      for (const parent of w.replaces) {
        const prior = seen.get(parent);
        requireSync(
          prior &&
            prior.entity === key &&
            prior.rank < op.rank &&
            Object.hasOwn(prior.writes, g),
          "缺少操作前序版本，请稍后重试",
        );
        removed.add(parent + ":" + g);
      }
      const evidence =
        g === "decision" && w.value.status === "已确认"
          ? (w.evidence ?? op.logs.find((l) => l.decision)?.snaps)
          : undefined;
      if (g === "decision" && w.value.status === "已确认")
        requireSync(
          Array.isArray(evidence) &&
            x.logs.some(
              (l) =>
                l.decision &&
                same(l.snaps, evidence) &&
                Object.keys({ ...w.value, ...l.decision }).every(
                  (k) => k === "archived" || w.value[k] === l.decision![k],
                ),
            ),
          "无法核对确认记录与资料版本",
        );
      choices.push({
        evidence,
        id: op.opId,
        device: op.device,
        at: op.at,
        value: w.value,
      });
      heads.get(key)!.set(g, choices);
    }
    seen.set(op.opId, op);
  }
  requireSync(Object.keys(j.files).length === used.size);
  for (const x of items.values()) {
    const map = heads.get(x.id)!;
    let confirmed: EventLog["snaps"];
    for (const [g, values] of map) {
      const active = values.filter((v) => !removed.has(v.id + ":" + g));
      map.set(g, active);
      const options = active.filter(
        (v, i) =>
          active.findIndex(
            (c) => same(c.value, v.value) && same(c.evidence, v.evidence),
          ) === i,
      );
      requireSync(options.length);
      if (options.length > 1)
        conflicts.push({ entity: x.id, group: g, options });
      const chosen =
        g === "archived"
          ? options.find((o) => !o.value.archived) || options[0]
          : options[0];
      if (g === "decision") confirmed = chosen.evidence;
      Object.assign(x.f, chosen.value);
    }
    if (x.f.current) x.f.current = display(labels, x.id, x.f.current);
    x.logs = x.logs.map((l) =>
      l.snaps
        ? {
            ...l,
            snaps: l.snaps.map((s) => ({
              ...s,
              label: display(labels, s.id, s.label),
            })),
          }
        : l,
    );
    if (x.kind === "note" && x.f.status === "已确认") {
      const ix = x.logs.findIndex(
        (l) =>
          l.decision &&
          same(
            l.snaps,
            confirmed?.map((s) => ({
              ...s,
              label: display(labels, s.id, s.label),
            })),
          ) &&
          Object.keys({ ...x.f, ...l.decision }).every(
            (k) => k === "archived" || x.f[k] === l.decision![k],
          ),
      );
      requireSync(ix >= 0, "找不到与决策一致的确认快照");
      const first = x.logs.findIndex((l) => l.decision);
      if (ix !== first) x.logs.splice(first, 0, ...x.logs.splice(ix, 1));
    }
  }
  const space = validate(
    {
      format: "dieji-1",
      scope: "local",
      rev,
      epoch,
      items: [...items.values()],
    },
    "local",
  );
  requireSync(space.items.find((x) => x.kind === "project")!.id === j.project);
  return { space, heads, labels, rank, conflicts };
}
export async function verify(j: Journal) {
  requireSync(
    j?.format === "dieji-sync-1",
    "请选择迭记同步包。旧版 JSON 请使用「从备份恢复」。",
  );
  requireSync(
    Array.isArray(j.changes) && j.files && typeof j.files === "object",
  );
  for (const [key, data] of Object.entries(j.files)) {
    requireSync(
      digestId(key) &&
        typeof data === "string" &&
        data.length <= 13981053 &&
        key === (await digest(data)),
      "附件校验失败，未应用更改",
    );
  }
  return projectJournal(j, id(), id());
}
export function resolution(
  view: View,
  device: string,
  entity: string,
  group: string,
  choice: string,
): Change {
  const conflict = view.conflicts.find(
    (c) => c.entity === entity && c.group === group,
  );
  const option = conflict?.options.find((o) => o.id === choice);
  requireSync(option, "冲突内容已变化，请重新选择");
  const x = view.space.items.find((x) => x.id === entity)!;
  return {
    opId: id(),
    entity,
    kind: x.kind,
    device,
    at: now(),
    rank: view.rank + 1,
    create: false,
    writes: {
      [group]: {
        value: option.value,
        ...(option.evidence ? { evidence: option.evidence } : {}),
        replaces: view.heads
          .get(entity)!
          .get(group)!
          .map((o) => o.id),
      },
    },
    versions: [],
    logs: [
      {
        at: now(),
        text:
          "已处理同步冲突 · " +
          (group === "decision"
            ? "决策"
            : group === "dates"
              ? "起止日期"
              : group),
      },
    ],
  };
}
