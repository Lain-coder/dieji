import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCheck,
  FolderSync,
  HardDrive,
  ArrowDownToLine,
  ArrowUpFromLine,
  RefreshCw,
  Unplug,
} from "lucide-react";
import { type Space, type Fields } from "../model";
import {
  configure,
  disconnect,
  importJournal,
  resolveConflict,
  state,
  type State,
} from "../store";
import { stamp } from "../editor";
import { availableProviders, binding, prepare, providerFor } from "./providers";
import { problem, type Connection } from "./contract";
import { previewPackage, synchronize } from "./drivers";
import type { Conflict, Option } from "./protocol";

const labels: Fields = {
  title: "标题",
  status: "状态",
  archived: "归档状态",
  decision: "讨论与决策",
  dates: "计划日期",
  start: "开始日期",
  end: "截止日期",
  module: "模块",
  owner: "负责人",
  body: "内容",
  current: "采用版本",
  goal: "当前目标",
  role: "分工",
  by: "确认人",
  assets: "关联资料",
  people: "参与人",
  reason: "理由",
  task: "任务",
  date: "记录日期",
  next: "下一步",
  major: "重大决策",
  phase: "阶段",
};
export function useSync(
  space: Space | undefined,
  update: (s: Space) => void,
  paused: boolean,
) {
  const [data, set] = useState<State>(),
    [syncing, working] = useState(false),
    [error, warn] = useState("");
  const local = space?.scope === "local";
  useEffect(() => {
    let live = true;
    if (local)
      state()
        .then((x) => {
          if (live) {
            set(x);
            if (x && x.meta.rev !== space.rev && !paused) update(x.view.space);
          }
        })
        .catch((e) => {
          if (live) warn(problem(e).message);
        });
    else {
      set(undefined);
      warn("");
    }
    return () => {
      live = false;
    };
  }, [space?.rev, local, paused]);
  const active = local && data?.meta.epoch === space.epoch ? data : undefined;
  useEffect(() => {
    if (paused || !active?.meta.link?.auto || active.meta.rev !== space?.rev)
      return;
    let live = true,
      timer: number,
      delay = 2000;
    const run = async () => {
      if (!live) return;
      if (document.hidden) {
        schedule(30000);
        return;
      }
      working(true);
      try {
        const next = await synchronize(active.meta.stream);
        if (live) {
          warn("");
          if (next) update(next);
          delay = 2000;
          schedule(30000);
        }
      } catch (e) {
        const err = problem(e);
        if (live) {
          warn(err.message);
          if (err.reason === "retry") {
            schedule(err.retryAfter ?? delay);
            delay = Math.min(120000, delay * 2);
          }
        }
      } finally {
        if (live) working(false);
      }
    };
    function schedule(ms: number) {
      clearTimeout(timer);
      timer = window.setTimeout(run, ms);
    }
    const wake = () => {
      if (!document.hidden) schedule(700);
    };
    schedule(active.pending.length ? 1200 : 30000);
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("online", wake);
    return () => {
      live = false;
      working(false);
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("online", wake);
    };
  }, [active, paused, space?.rev]);
  const status =
    active && active.meta.rev !== space?.rev
      ? "核对中"
      : active?.view.conflicts.length
        ? active.view.conflicts.length + " 处冲突"
        : error
          ? active?.meta.link
            ? "同步暂停"
            : "检查同步设置"
          : syncing
            ? "正在同步"
            : active?.meta.link
              ? active.pending.length
                ? "待写入 " + active.pending.length + " 条"
                : active.meta.link.last
                  ? providerFor(active.meta.link)?.written || "连接不可用"
                  : "尚未同步"
              : "";
  return { active, status, error, warn };
}
function describe(s: State, c: Conflict, option: Option) {
  const lookup = (key: string) =>
    s.view.space.items.find((x) => x.id === key)?.f.title || key;
  return (
    Object.entries(option.value)
      .map(([k, v]) => {
        let text = v;
        if (["owner", "task"].includes(k)) text = lookup(v);
        if (k === "assets")
          text =
            option.evidence
              ?.map(
                (ref) =>
                  ref.title + " · " + s.view.labels.get(ref.id)?.get(ref.label),
              )
              .join("、") || v.split(",").map(lookup).join("、");
        if (k === "current") text = s.view.labels.get(c.entity)?.get(v) || v;
        if (k === "archived") text = v ? "归档" : "保持活动";
        return (c.group === k ? "" : (labels[k] || k) + " · ") + (text || "空");
      })
      .join("\n") || "保持活动"
  );
}
function download(s: State) {
  const blob = new Blob([JSON.stringify(s.journal)], {
    type: "application/json",
  });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "dieji-" + s.journal.stream.slice(0, 8) + ".dieji.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
export function SyncPanel({
  data: s,
  hasProject,
  error,
  warn,
  update,
  busy,
  run,
}: {
  data?: State;
  hasProject: boolean;
  error: string;
  warn: (msg: string) => void;
  update: (s: Space) => void;
  busy: boolean;
  run: (fn: () => Promise<void>) => Promise<void>;
}) {
  const [candidate, select] = useState<Connection>(),
    [preview, show] = useState<Awaited<ReturnType<typeof previewPackage>>>(),
    [message, notify] = useState("");
  const link = s?.meta.link;
  const connected = link && providerFor(link);
  const choices = availableProviders();
  const joins = choices.flatMap((p) => (p.join ? [p.join] : []));
  const [automatic, setAutomatic] = useState<boolean>();
  useEffect(() => {
    setAutomatic(undefined);
  }, [s?.meta.rev]);
  const act = (fn: () => Promise<void>) =>
    run(async () => {
      notify("");
      warn("");
      try {
        await fn();
      } catch (e) {
        const reason = problem(e);
        if (!(e instanceof DOMException && e.name === "AbortError"))
          warn(reason.message);
      }
    });
  if (hasProject && !s) return <p>{error || "正在读取本机同步记录…"}</p>;
  const picker = (
    <label className="upload outline">
      <ArrowDownToLine />
      导入同步包
      <input
        disabled={busy}
        type="file"
        accept=".json"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f)
            void act(async () => {
              show(undefined);
              select(undefined);
              show(await previewPackage(f, s));
            });
        }}
      />
    </label>
  );
  return (
    <div className="sync">
      {s && (
        <div className="syncStatus">
          {link ? <FolderSync /> : <HardDrive />}
          <div>
            <strong>
              {link
                ? connected?.bind(link).label || "连接不可用"
                : "仅本机保存"}
            </strong>
            <small>
              {link
                ? s.pending.length
                  ? "有 " + s.pending.length + " 条变更待写入"
                  : "没有待写入的变更"
                : "未连接同步服务，所有数据仅保存在此浏览器。"}
            </small>
            {link?.last && <small>上次写入或核对 · {stamp(link.last)}</small>}
          </div>
        </div>
      )}
      {busy && <p role="status">正在处理，请保持窗口打开…</p>}
      {error && <div role="alert">{error}</div>}
      {message && (
        <div role="status" className="accent">
          <CheckCheck /> {message}
        </div>
      )}
      {s && s.view.conflicts.length > 0 && (
        <section className="issues">
          <h3>
            <AlertTriangle /> 需要处理 · {s.view.conflicts.length}
          </h3>
          <p>不同设备修改了同一项。以下版本都已保存，选定前该记录暂停编辑。</p>
          {s.view.conflicts.map((c) => (
            <section key={c.entity + c.group}>
              <strong>
                {s.view.space.items.find((x) => x.id === c.entity)?.f.title} ·{" "}
                {labels[c.group] || c.group}
              </strong>
              {c.options.map((o) => (
                <button
                  key={o.id}
                  disabled={busy}
                  className="choiceValue"
                  onClick={() =>
                    act(async () => {
                      if (
                        !confirm(
                          "将采用此版本，其他修改保留在同步历史中。继续？",
                        )
                      )
                        return;
                      update(
                        await resolveConflict(
                          s.meta.rev,
                          c.entity,
                          c.group,
                          o.id,
                        ),
                      );
                      notify("已记录选择，请将结果同步到其他设备。");
                    })
                  }
                >
                  <span>
                    <small>
                      {o.device === s.meta.device
                        ? "本机"
                        : "设备 " + o.device.slice(0, 6)}{" "}
                      · {stamp(o.at)}
                    </small>
                    {describe(s, c, o)}
                  </span>
                  <b>采用</b>
                </button>
              ))}
            </section>
          ))}
        </section>
      )}
      {s && (
        <section>
          {link ? (
            <>
              <h3>{connected?.name || "不支持的同步服务"}</h3>
              <p>
                {connected?.connected ||
                  "可以导出同步包，再断开连接。本机数据会保留。"}
              </p>
              <label className="check">
                <input
                  type="checkbox"
                  checked={automatic ?? link.auto}
                  disabled={busy || !connected}
                  onChange={(e) => {
                    const auto = e.target.checked;
                    setAutomatic(auto);
                    void act(async () => {
                      try {
                        update(await configure(s.meta.rev, { ...link, auto }));
                      } catch (e) {
                        setAutomatic(undefined);
                        throw e;
                      }
                    });
                  }}
                />
                在工作区前台自动同步
              </label>
              <div className="syncActions">
                <button
                  className="primary"
                  disabled={busy || !connected}
                  onClick={() =>
                    act(async () => {
                      await binding(link).authorize();
                      const next = await synchronize(s.meta.stream, true);
                      if (next) update(next);
                      notify("已核对同步内容。");
                    })
                  }
                >
                  <RefreshCw />
                  立即同步
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      if (
                        confirm(
                          "断开后保留本机和同步端的数据。当前待写入 " +
                            s.pending.length +
                            " 条。确定断开？",
                        )
                      ) {
                        update(await disconnect(s.meta.rev));
                        notify("已断开，文件未删除。");
                      }
                    })
                  }
                >
                  <Unplug />
                  断开
                </button>
              </div>
            </>
          ) : choices.length ? (
            choices.map((provider) => (
              <div key={provider.name}>
                <h3>{provider.name}</h3>
                <p>{provider.description}</p>
                <button
                  className="outline"
                  disabled={busy}
                  onClick={() =>
                    act(async () => {
                      select(undefined);
                      show(undefined);
                      select(await prepare(provider, s.journal));
                    })
                  }
                >
                  <FolderSync />
                  {provider.pickLabel}
                </button>
                {candidate && providerFor(candidate) === provider && (
                  <div className="preview">
                    <strong>
                      读写测试通过 · {provider.bind(candidate).label}
                    </strong>
                    <p>
                      连接后点击「立即同步」或开启自动同步，将写入明文项目、历史和附件。
                    </p>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        act(async () => {
                          update(await configure(s.meta.rev, candidate));
                          select(undefined);
                          notify("已连接。请选择立即同步或开启自动同步。");
                        })
                      }
                    >
                      {provider.connectLabel}
                    </button>
                  </div>
                )}
              </div>
            ))
          ) : (
            <p>
              此浏览器未提供可用的同步服务。可使用下方同步包，或在桌面版
              Chrome、Edge 中连接文件夹。
            </p>
          )}
        </section>
      )}
      <section>
        <h3>{s ? "同步包" : "从另一台设备加入"}</h3>
        <p>
          {s
            ? "先导出，在另一台设备导入。修改后将新包传回合并。两台设备需从同一同步包开始。"
            : "请在原设备的「数据与同步」中导出同步包。普通备份请从开始页恢复。"}
        </p>
        <div className="syncActions">
          {s && (
            <button
              className="outline"
              disabled={busy}
              onClick={() => download(s)}
            >
              <ArrowUpFromLine />
              导出同步包
            </button>
          )}
          {picker}
          {!s &&
            joins.map((join) => (
              <button
                className="outline"
                key={join.label}
                disabled={busy}
                onClick={() =>
                  act(async () => {
                    show(undefined);
                    show(await join.preview());
                  })
                }
              >
                <FolderSync />
                {join.label}
              </button>
            ))}
        </div>
        <small>包含明文历史、冲突分支和附件。请只与可信成员交换。</small>
        {preview && (
          <div className="preview">
            <strong>{preview.title}</strong>
            {preview.connection && (
              <p>
                将连接「{binding(preview.connection).label}」，默认手动同步。
              </p>
            )}
            <p>
              新增 {preview.count} 条变更，合并后有 {preview.conflicts} 处冲突。
              {link ? "新增记录将进入当前连接的待同步队列。" : ""}
            </p>
            <button
              className="primary"
              disabled={busy || !preview.count}
              onClick={() =>
                act(async () => {
                  const merged = await importJournal(
                    preview.journal,
                    preview.rev,
                    preview.connection,
                  );
                  update(merged);
                  show(undefined);
                  notify("已导入并保存到本机。");
                })
              }
            >
              {preview.count ? (s ? "确认合并" : "加入项目") : "已是最新"}
            </button>
          </div>
        )}
      </section>
      {s && (
        <small>
          本机 {s.meta.device.slice(0, 6)} · 分支 {s.meta.stream.slice(0, 8)} ·{" "}
          {s.journal.changes.length} 条操作
        </small>
      )}
    </div>
  );
}
