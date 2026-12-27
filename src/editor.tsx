import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  X,
  Paperclip,
  ArrowUpRight,
  Check,
  MessageSquare,
  History,
  FileText,
} from "lucide-react";
import {
  item,
  day,
  now,
  types,
  states,
  merge,
  type Item,
  type Space,
  type Fields,
  type Version,
  type EventLog,
} from "./model";
import { same } from "./sync/protocol";
import { platform } from "./client";
export const stamp = (iso: string) =>
  new Date(iso).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
export const message = (e: unknown) =>
  e instanceof Error
    ? e.name === "QuotaExceededError"
      ? "本地空间不足，请先导出备份并释放磁盘空间。"
      : e.message
    : "本地操作失败，请检查浏览器存储权限。";
export function Modal({
  children,
  close,
  label,
}: {
  children: ReactNode;
  close: () => void;
  label: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      aria-label={label}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="modalHead">
        <strong>{label}</strong>
        <button type="button" aria-label="关闭" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
const names: Fields = {
  title: "标题",
  role: "分工",
  body: "内容",
  status: "状态",
  owner: "负责人",
  module: "分类",
  start: "开始日期",
  end: "截止日期",
  task: "关联任务",
  assets: "关联资料",
  by: "确认人",
  major: "重大决策",
  phase: "当前阶段",
  goal: "当前目标",
  current: "当前采用",
  reason: "理由",
  next: "下一步",
  people: "参与人",
  date: "会议日期",
  archived: "归档",
};
const blank = { label: "", url: "", body: "", file: "", data: "", at: "" };
export function Editor({
  base,
  space,
  load,
  save,
  close,
  open,
}: {
  base: Item;
  space: Space;
  load: () => Promise<Space>;
  save: (s: Space) => Promise<void>;
  close: () => void;
  open: (x: Item) => void;
}) {
  const kind = base.kind,
    isNew = !space.items.some((x) => x.id === base.id);
  const [f, set] = useState(base.f),
    [comment, setComment] = useState(""),
    [v, version] = useState<Version>(blank),
    [add, adding] = useState(isNew && kind === "asset"),
    [adopt, adopting] = useState(true),
    [busy, working] = useState(false),
    [error, fail] = useState("");
  const dirty =
    JSON.stringify(f) !== JSON.stringify(base.f) || comment || v !== blank;
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    if (platform === "windows") {
      document.documentElement.setAttribute("data-draft", "");
      return () => document.documentElement.removeAttribute("data-draft");
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  const safe = () => !busy && (!dirty || confirm("放弃尚未保存的修改？"));
  const list = (k: string) =>
    space.items.filter(
      (x) =>
        x.kind === k &&
        (!x.f.archived ||
          x.id === f.owner ||
          x.id === f.task ||
          selected.includes(x.id)),
    );
  const find = (key: string) => space.items.find((x) => x.id === key);
  const link = (x: Item) => (
    <button
      type="button"
      className="link"
      key={x.id}
      onClick={() => {
        if (safe()) open(x);
      }}
    >
      {x.f.title}
      <ArrowUpRight />
    </button>
  );
  const selected = f.assets?.split(",").filter(Boolean) || [];
  function change(k: string, val: string) {
    set({ ...f, [k]: val });
  }
  function input(k: string, label = names[k], type = "text") {
    const props = {
      value: f[k] || "",
      onChange: (
        e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
      ) => change(k, e.target.value),
    };
    return (
      <label>
        {label}
        {type === "area" ? (
          <textarea {...props} />
        ) : (
          <input
            {...props}
            type={type}
            required={k === "title" || k === "by"}
            autoFocus={k === "title" && isNew}
          />
        )}
      </label>
    );
  }
  function pick(k: string, values: (string | Item)[], empty?: string) {
    return (
      <label>
        {names[k]}
        <select
          aria-label={names[k]}
          value={f[k] || ""}
          onChange={(e) => change(k, e.target.value)}
        >
          {empty && <option value="">{empty}</option>}
          {values.map((a) =>
            typeof a === "string" ? (
              <option key={a}>{a}</option>
            ) : (
              <option key={a.id} value={a.id}>
                {a.f.title}
              </option>
            ),
          )}
        </select>
      </label>
    );
  }
  async function attach(file?: File) {
    if (!file) return;
    working(true);
    fail("");
    try {
      if (!file.size) throw Error("附件为空，请重新选择。");
      if (file.size > 10 * 1024 * 1024)
        throw Error("单个附件上限为 10 MiB，请改用链接。");
      const data = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(r.error);
        r.readAsDataURL(new Blob([file], { type: "application/octet-stream" }));
      });
      version((old) => ({ ...old, data, file: file.name }));
    } catch (e) {
      fail(message(e));
    } finally {
      working(false);
    }
  }
  async function submit(archive = false) {
    working(true);
    fail("");
    try {
      const latest = await load(),
        existing = latest.items.find((x) => x.id === base.id);
      if (!isNew && !existing) throw Error("项目已被恢复，请关闭并重新载入。");
      if (space.epoch !== latest.epoch)
        throw Error("此项目已从备份恢复，请关闭草稿并重新载入。");
      if (
        space.items.find((x) => x.kind === "project")?.id !==
        latest.items.find((x) => x.kind === "project")?.id
      )
        throw Error("本地项目已经更换，请重新打开工作区。");
      const old = existing || base;
      const { result: r, conflict } = merge(
        base.f,
        { ...f, title: f.title.trim() },
        old.f,
      );
      for (const k of conflict) {
        if (
          !confirm(
            names[k] +
              " 已在其他窗口修改。\n最新值：" +
              (old.f[k] || "空") +
              "\n你的值：" +
              (f[k] || "空") +
              "\n确定使用你的值？取消将保留草稿。",
          )
        )
          throw Error("未保存，请核对最新内容后重试。");
      }
      if (
        kind === "member" &&
        latest.items.some(
          (x) =>
            x.kind === "member" && x.id !== old.id && x.f.title === r.title,
        )
      )
        throw Error("该成员名称已存在，请添加区分信息。");
      if (!r.title) throw Error("请输入名称或标题");
      if (archive) r.archived = base.f.archived ? "" : "是";
      const at = now(),
        logs: EventLog[] = [],
        versions = [...old.versions];
      if (add) {
        if (!v.label.trim() || !(v.body.trim() || v.url || v.data))
          throw Error("请填写版本号，并添加说明、链接或文件。");
        if (
          old.versions.length !== base.versions.length ||
          old.f.current !== base.f.current
        )
          throw Error("资料版本已变动，请重新打开后添加。");
        versions.unshift({ ...v, label: v.label.trim(), at });
        if (adopt) r.current = v.label.trim();
        logs.push({ at, text: "新增版本 " + v.label.trim() });
      }
      const changed = Object.keys(r).filter((k) => r[k] !== old.f[k]);
      if (
        kind === "note" &&
        r.status === "已确认" &&
        (isNew || changed.some((k) => k !== "archived"))
      ) {
        if (!r.by?.trim()) throw Error("请登记确认人");
        const snaps = (r.assets || "")
          .split(",")
          .filter(Boolean)
          .map((key) => {
            const asset = latest.items.find((x) => x.id === key),
              shown = find(key);
            if (!asset?.f.current)
              throw Error("关联资料尚未采用版本，请先选择采用版本。");
            if (
              asset.f.current !== shown?.f.current ||
              asset.f.title !== shown?.f.title ||
              !same(
                asset.versions.find((v) => v.label === asset.f.current),
                shown.versions.find((v) => v.label === shown.f.current),
              )
            )
              throw Error("关联资料已更新，请重新打开核对版本。");
            return { id: key, title: asset.f.title, label: asset.f.current };
          });
        if (
          !confirm(
            "以「" +
              r.by +
              "」登记本次决策，并固定当前内容和 " +
              snaps.length +
              " 份资料版本？",
          )
        )
          throw Error("已取消确认，草稿仍保留。");
        logs.push({ at, text: r.by + " 确认决策", snaps, decision: { ...r } });
      }
      if (changed.length || isNew)
        logs.push({
          at,
          transition:
            r.status && (isNew || old.f.status !== r.status)
              ? { from: isNew ? "" : old.f.status, to: r.status }
              : undefined,
          text: isNew
            ? "创建" + types[kind] + (r.status ? " · " + r.status : "")
            : "修改 " +
              changed
                .map((k) =>
                  ["status", "owner", "current", "archived", "title"].includes(
                    k,
                  )
                    ? names[k] +
                      " " +
                      (find(old.f[k])?.f.title || old.f[k] || "无") +
                      " → " +
                      (find(r[k])?.f.title || r[k] || "无")
                    : names[k],
                )
                .join("、"),
        });
      if (comment.trim())
        logs.unshift({ at, text: comment.trim(), comment: true });
      if (!logs.length) {
        close();
        return;
      }
      const updated = {
        ...old,
        f: r,
        versions,
        logs: [...logs, ...(isNew ? [] : old.logs)],
      };
      await save({
        ...latest,
        items: isNew
          ? [...latest.items, updated]
          : latest.items.map((x) => (x.id === old.id ? updated : x)),
      });
      close();
    } catch (e) {
      fail(message(e));
    } finally {
      working(false);
    }
  }
  const related = space.items.filter(
    (x) =>
      x.f.task === base.id ||
      x.f.owner === base.id ||
      x.f.assets?.split(",").includes(base.id) ||
      x.id === f.task,
  );
  return (
    <Modal
      label={(isNew ? "新建" : "编辑") + types[kind]}
      close={() => safe() && close()}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <fieldset disabled={busy}>
          {input(
            "title",
            kind === "member"
              ? "姓名"
              : kind === "project"
                ? "项目名称"
                : "标题",
          )}
          {kind === "project" && (
            <>
              {input("phase")}
              {input("goal", "当前目标", "area")}
            </>
          )}
          {kind === "member" && input("role")}
          {kind === "task" && (
            <>
              <div className="pair">
                {pick("status", states)}
                {pick("owner", list("member"), "未分配")}
              </div>
              {input("module", "模块")}
              <div className="pair">
                {input("start", undefined, "date")}
                {input("end", undefined, "date")}
              </div>
              {input("body", "任务描述", "area")}
            </>
          )}
          {kind === "note" && (
            <>
              <div className="pair">
                {pick("status", ["讨论中", "待确认", "已确认"])}
                {input("date", undefined, "date")}
              </div>
              {input("people")}
              {input("body", "讨论与结论", "area")}
              {input("reason")}
              {input("next")}
              {pick("task", list("task"), "不关联")}
              {list("asset").length > 0 && (
                <section>
                  <small>关联资料 · 确认时记录采用版本</small>
                  {list("asset").map((a) => (
                    <label className="check" key={a.id}>
                      <input
                        type="checkbox"
                        checked={selected.includes(a.id)}
                        onChange={(e) =>
                          change(
                            "assets",
                            (e.target.checked
                              ? [...selected, a.id]
                              : selected.filter((k) => k !== a.id)
                            ).join(","),
                          )
                        }
                      />
                      {a.f.title} · {a.f.current || "未采用"}
                    </label>
                  ))}
                </section>
              )}
              {f.status === "已确认" && (
                <>
                  {input("by", "确认人（本地登记）")}
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={f.major === "是"}
                      onChange={(e) =>
                        change("major", e.target.checked ? "是" : "")
                      }
                    />
                    重大决策
                  </label>
                </>
              )}
            </>
          )}
          {kind === "asset" && (
            <>
              {input("module")}
              {!isNew &&
                pick(
                  "current",
                  base.versions.map((v) => v.label),
                  "暂不采用",
                )}
              {base.versions.map((a) => (
                <details key={a.label}>
                  <summary>
                    {a.label} {a.label === f.current ? " · 当前采用" : ""}　
                    {stamp(a.at)}
                  </summary>
                  <p>{a.body}</p>
                  {a.url && (
                    <a href={a.url} rel="noreferrer" target="_blank">
                      打开外部链接 ↗
                    </a>
                  )}{" "}
                  {a.file && (
                    <a href={a.data} download={a.file}>
                      <Paperclip />
                      {a.file}
                    </a>
                  )}
                </details>
              ))}
              {!add ? (
                <button
                  type="button"
                  className="outline"
                  onClick={() => adding(true)}
                >
                  添加版本
                </button>
              ) : (
                <>
                  <label>
                    版本号
                    <input
                      required
                      value={v.label}
                      placeholder="如 v1.0"
                      onChange={(e) => version({ ...v, label: e.target.value })}
                    />
                  </label>
                  <label>
                    版本说明 / 来源
                    <textarea
                      value={v.body}
                      onChange={(e) => version({ ...v, body: e.target.value })}
                    />
                  </label>
                  <label>
                    外部链接
                    <input
                      type="url"
                      value={v.url}
                      onChange={(e) => version({ ...v, url: e.target.value })}
                    />
                  </label>
                  <label>
                    本地附件 · 最多 10 MiB
                    <input
                      type="file"
                      onChange={(e) => void attach(e.target.files?.[0])}
                    />
                  </label>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={adopt}
                      onChange={(e) => adopting(e.target.checked)}
                    />
                    采用新版本
                  </label>
                </>
              )}
            </>
          )}
          {kind === "task" && !isNew && (
            <button
              className="outline"
              type="button"
              onClick={() => {
                if (safe())
                  open(
                    item("note", "", {
                      status: "讨论中",
                      date: day(),
                      task: base.id,
                    }),
                  );
              }}
            >
              <MessageSquare />
              发起关联讨论
            </button>
          )}
          {related.length > 0 && (
            <section>
              <small>相关记录</small>
              {related.map(link)}
            </section>
          )}
          {!isNew && (
            <>
              <label>
                添加评论
                <textarea
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder="记录进展或补充信息…"
                />
              </label>
              <section>
                <h3>评论与历史</h3>
                {base.logs.map((l, i) => (
                  <article key={i}>
                    {l.comment ? <MessageSquare /> : <History />}
                    <div>
                      <span>{l.text}</span>
                      <small>{stamp(l.at)}</small>
                      {l.decision && (
                        <details>
                          <summary>查看确认快照</summary>
                          <p>
                            {[
                              l.decision.title,
                              l.decision.date,
                              l.decision.people,
                              l.decision.body,
                              l.decision.reason,
                              l.decision.next,
                            ]
                              .filter(Boolean)
                              .join("\n")}
                          </p>
                          {l.snaps?.map((s) => {
                            const asset = find(s.id)!;
                            const ver = asset.versions.find(
                              (v) => v.label === s.label,
                            )!;
                            return (
                              <section key={s.id}>
                                <FileText /> {s.title} · {s.label}
                                <p>{ver.body}</p>
                                {ver.file && (
                                  <a href={ver.data} download={ver.file}>
                                    {ver.file}
                                  </a>
                                )}{" "}
                                {ver.url && (
                                  <a
                                    href={ver.url}
                                    rel="noreferrer"
                                    target="_blank"
                                  >
                                    打开版本链接
                                  </a>
                                )}
                                {link(asset)}
                              </section>
                            );
                          })}
                        </details>
                      )}
                    </div>
                  </article>
                ))}
              </section>
            </>
          )}
        </fieldset>
        <footer>
          {error && <div role="alert">{error}</div>}
          {!isNew && kind !== "project" && (
            <button
              disabled={busy}
              type="button"
              onClick={() => void submit(true)}
            >
              {f.archived ? "取消归档" : "归档"}
            </button>
          )}
          <span />
          <button type="button" onClick={() => safe() && close()}>
            取消
          </button>
          <button disabled={busy} className="primary">
            <Check />
            {busy ? "处理中…" : "保存"}
          </button>
        </footer>
      </form>
    </Modal>
  );
}
