export const states = ["待处理", "进行中", "待验收", "已完成", "已暂停"];
export const types = {
  task: "任务",
  note: "讨论",
  asset: "资料",
  member: "成员",
  project: "项目",
};
export type Kind = keyof typeof types;
export type Fields = Record<string, string>;
export type Version = {
  label: string;
  body: string;
  url: string;
  at: string;
  file: string;
  data: string;
};
export type Snap = { id: string; title: string; label: string };
export type EventLog = {
  at: string;
  text: string;
  comment?: boolean;
  snaps?: Snap[];
  decision?: Fields;
  transition?: { from: string; to: string };
};
export type Item = {
  id: string;
  kind: Kind;
  f: Fields;
  versions: Version[];
  logs: EventLog[];
};
export type Space = {
  format: "dieji-1";
  scope: "demo" | "local";
  rev: string;
  epoch?: string;
  items: Item[];
};
export const id = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
export const day = (offset = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return new Date(+d - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 10);
};
export function item(kind: Kind, title = "", f: Fields = {}): Item {
  return {
    id: id(),
    kind,
    f: { title, ...(kind === "task" ? { status: states[0] } : {}), ...f },
    versions: [],
    logs: [{ at: now(), text: "创建" + types[kind] }],
  };
}
export function create(title: string, goal = "", demo = false): Space {
  const project = item("project", title, {
    goal,
    phase: demo ? "内部测试" : "",
  });
  const space: Space = {
    format: "dieji-1",
    scope: demo ? "demo" : "local",
    rev: id(),
    items: [project],
  };
  if (!demo) return space;
  const members = ["林舟", "叶宁", "阿岚"].map((n, i) =>
    item("member", n, { role: ["客户端开发", "产品设计", "测试与文档"][i] }),
  );
  const asset = item("asset", "阅读器交互规范", {
    current: "v1.1",
    module: "设计",
  });
  asset.versions = ["v1.0", "v1.1"].map((label, i) => ({
    label,
    body: i ? "增加快捷键与焦点顺序。" : "阅读时隐藏工具栏，轻触正文唤出。",
    url: "",
    file: "",
    data: "",
    at: now(),
  }));
  const tasks = [
    "优化长文滚动时的图片加载",
    "完成夜间阅读配色",
    "验证断网后的书签恢复",
    "补充 EPUB 导入错误提示",
    "整理首轮测试反馈",
    "支持键盘翻页",
    "接入本地书架索引",
    "绘制空书架插画",
    "修复目录跳转偏移",
    "导出阅读笔记",
  ].map((t, i) => {
    const status = states[[1, 1, 2, 0, 0, 3, 3, 3, 3, 0][i]];
    const task = item("task", t, {
      status,
      owner: members[[0, 1, 2, 0, 2, 0, 0, 1, 0, 1][i]].id,
      module: ["阅读器", "视觉", "离线", "书架", "测试"][i % 5],
      start: day(i - 6),
      end: day(i - 2),
      body:
        i === 0
          ? "仅预加载当前章节和下一章节中的图片，检查快速翻页时的内存占用。"
          : "",
    });
    task.logs[0] = {
      at: new Date(Date.now() - (i + 1) * 3600000).toISOString(),
      text: "创建任务 · " + status,
      transition: { from: "", to: status },
    };
    return task;
  });
  const note = item("note", "阅读界面默认收起工具栏", {
    body: "减少长时间阅读时的视觉干扰。",
    task: tasks[0].id,
    assets: asset.id,
    by: "叶宁",
    status: "已确认",
    major: "是",
  });
  note.logs.unshift({
    at: now(),
    text: "叶宁 确认决策",
    snaps: [{ id: asset.id, title: asset.f.title, label: "v1.0" }],
    decision: { ...note.f },
  });
  space.items.push(
    ...members,
    asset,
    ...tasks,
    note,
    item("note", "首次导入是否需要引导？", {
      status: "讨论中",
      body: "尝试让用户直接从空书架导入第一本书。",
      task: tasks[3].id,
    }),
  );
  return space;
}
export function merge(base: Fields, mine: Fields, latest: Fields) {
  const result = { ...latest },
    conflict: string[] = [];
  for (const k of Object.keys(mine)) {
    if (mine[k] === base[k] || mine[k] === latest[k]) continue;
    if (latest[k] !== base[k]) conflict.push(k);
    result[k] = mine[k];
  }
  return { result, conflict };
}
function check(
  ok: unknown,
  msg = "备份格式或引用无效，原数据未改动",
): asserts ok {
  if (!ok) throw Error(msg);
}
function isURL(s: string) {
  try {
    return Boolean(new URL(s).host);
  } catch {
    return false;
  }
}
const str = (x: unknown) => typeof x === "string";
const validDate = (s: string) => str(s) && Number.isFinite(Date.parse(s));
const fields = (f: Fields) =>
  f &&
  Object.getPrototypeOf(f) === Object.prototype &&
  Object.values(f).every(str) &&
  !Object.keys(f).some((k) =>
    ["__proto__", "constructor", "prototype"].includes(k),
  ) &&
  str(f.title) &&
  f.title.trim();
export function validate(s: Space, scope: Space["scope"]) {
  check(
    ["demo", "local"].includes(scope) &&
      s?.format === "dieji-1" &&
      str(s.rev) &&
      (!s.epoch || str(s.epoch)) &&
      Array.isArray(s.items),
  );
  check(s.scope === scope, "示例与正式项目不能互相恢复");
  const all = new Map(s.items.map((x) => [x.id, x]));
  check(
    all.size === s.items.length &&
      s.items.filter((x) => x.kind === "project").length === 1,
  );
  for (const x of s.items) {
    const f = x.f;
    check(
      str(x.id) &&
        /^[a-zA-Z0-9-]+$/.test(x.id) &&
        str(x.kind) &&
        Object.hasOwn(types, x.kind) &&
        fields(f) &&
        Array.isArray(x.logs) &&
        x.logs.length &&
        Array.isArray(x.versions),
    );
    check(!f.owner || all.get(f.owner)?.kind === "member");
    check(!f.task || all.get(f.task)?.kind === "task");
    check(
      !f.assets ||
        f.assets.split(",").every((a) => all.get(a)?.kind === "asset"),
    );
    if (x.kind === "task")
      check(
        states.includes(f.status) &&
          [f.start, f.end].every(
            (d) =>
              !d ||
              (/^\d{4}-\d{2}-\d{2}$/.test(d) &&
                validDate(d) &&
                new Date(d).toISOString().startsWith(d)),
          ) &&
          (!f.start || !f.end || f.start <= f.end),
        "请检查任务状态和起止日期",
      );
    if (x.kind === "note" && f.status === "已确认") {
      const confirmed = x.logs.find((l) => l.decision)?.decision;
      check(
        confirmed &&
          Object.keys({ ...confirmed, ...f }).every(
            (k) => k === "archived" || confirmed[k] === f[k],
          ),
      );
    }
    if (x.kind === "note")
      check(
        ["讨论中", "待确认", "已确认"].includes(f.status) &&
          (f.status !== "已确认" ||
            (f.by?.trim() && x.logs.some((l) => l.decision))),
      );
    check(
      new Set(x.versions.map((v) => v.label)).size === x.versions.length,
      "版本号已存在",
    );
    for (const v of x.versions) {
      check(
        [v.label, v.url, v.body, v.file, v.data].every(str) &&
          v.label.trim() &&
          validDate(v.at),
      );
      check(
        !v.url || (/^https?:\/\//i.test(v.url) && isURL(v.url)),
        "资料链接应为 HTTP 或 HTTPS 地址",
      );
      check(Boolean(v.file) === Boolean(v.data) && v.data.length <= 13981053);
      check(
        !v.data ||
          /^data:application\/octet-stream;base64,[A-Za-z0-9+/]*={0,2}$/.test(
            v.data,
          ),
      );
    }
    if (x.kind === "asset")
      check(
        x.versions.length &&
          (!f.current || x.versions.some((v) => v.label === f.current)),
      );
    for (const l of x.logs) {
      check(
        validDate(l.at) && str(l.text) && (!l.decision || fields(l.decision)),
      );
      if (l.transition) check(str(l.transition.from) && str(l.transition.to));
      if (l.decision) {
        const ids = l.decision.assets?.split(",").filter(Boolean) || [];
        check(
          l.decision.status === "已确认" &&
            l.decision.by?.trim() &&
            Array.isArray(l.snaps) &&
            ids.length === l.snaps.length &&
            ids.every((id, i) => l.snaps?.[i].id === id),
        );
      }
      if (l.snaps)
        check(
          Array.isArray(l.snaps) &&
            l.snaps.every(
              (a) =>
                str(a.title) &&
                all.get(a.id)?.kind === "asset" &&
                all.get(a.id)?.versions.some((v) => v.label === a.label),
            ),
        );
    }
  }
  return s;
}
