import { useState, useEffect, useRef, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  PanelsTopLeft,
  ListChecks,
  GitBranch,
  MessagesSquare,
  FolderClosed,
  Users,
  Plus,
  ChevronRight,
  ChevronsUpDown,
  Search,
  PanelLeft,
  Database,
  CloudOff,
  CheckCheck,
  Download,
  Upload,
  ArrowRight,
  Pencil,
  CalendarDays,
  Circle,
  CircleCheck,
  CircleDashed,
  CirclePause,
  CircleDot,
  FileText,
  BookOpen,
  History,
  Archive,
  ChevronDown,
  MonitorDown,
  Info,
  HardDrive,
  Link2,
  Milestone,
  MessageCircle,
  FolderSync,
  RefreshCw,
} from "lucide-react";
import {
  create,
  day,
  item,
  states,
  types,
  validate,
  type Item,
  type Space,
  type Kind,
} from "./model";
import { read, write, subscribe, recoveryCopy } from "./store";
import { downloadJson, packaged, platform, version } from "./client";
import { SyncPanel, useSync } from "./sync/panel";
import { Editor, Modal, message, stamp } from "./editor";
import "./app.css";
const pages = [
  "项目总览",
  "开发任务",
  "时间轴",
  "会议与决策",
  "资料库",
  "团队成员",
];
const icons = [
  PanelsTopLeft,
  ListChecks,
  GitBranch,
  MessagesSquare,
  FolderClosed,
  Users,
];
const kinds: Kind[] = ["task", "task", "task", "note", "asset", "member"];
const last = "dieji:last:v1";
const appInfo = packaged ? "关于迭记" : "安装迭记";
type Scope = Space["scope"];
function Brand() {
  return (
    <div className="brand">
      <img src="./192.png" alt="" />
      迭记
    </div>
  );
}
function Status({ s }: { s: string }) {
  const n = states.indexOf(s);
  const Icon =
    [CircleDashed, CircleDot, Circle, CircleCheck, CirclePause][n] ||
    MessageCircle;
  return <Icon className={"s" + n} aria-label={s} />;
}
function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
function LicenseNotices() {
  const [text, setText] = useState("");
  return (
    <details
      onToggle={async (event) => {
        if (!event.currentTarget.open || text) return;
        try {
          const response = await fetch("./notices.txt");
          if (!response.ok) throw Error();
          setText(await response.text());
        } catch {
          setText("未能读取应用内的许可文件。请检查安装包是否完整。");
        }
      }}
    >
      <summary>开源许可与第三方声明</summary>
      <p style={{ whiteSpace: "pre-wrap", fontSize: 12 }}>{text}</p>
    </details>
  );
}
function remember(scope?: Scope) {
  try {
    if (scope) localStorage.setItem(last, scope);
    else localStorage.removeItem(last);
  } catch {
    /* The workspace itself stays available via the chooser. */
  }
}
interface Install extends Event {
  prompt: () => Promise<void>;
}
function App() {
  const [space, setSpace] = useState<Space>(),
    [ready, readySet] = useState(false),
    [exists, existsSet] = useState(false),
    [error, fail] = useState(""),
    [busy, setBusy] = useState(false);
  const [page, go] = useState(0),
    [panel, show] = useState(""),
    [edit, setEditing] = useState<Item>(),
    [menu, toggle] = useState(false),
    [plan, schedule] = useState(false);
  const [query, search] = useState(""),
    [owner, assign] = useState(""),
    [status, filter] = useState(""),
    [group, groupBy] = useState("status"),
    [archive, arch] = useState(false);
  const [install, offer] = useState<Install>(),
    [offline, net] = useState(!navigator.onLine),
    [cached, cache] = useState(packaged),
    [update, upgrade] = useState(false),
    [stale, changed] = useState(false);
  const [restore, preview] = useState<Space>(),
    [saved, mark] = useState("");
  const [failedStartup, startupFailure] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const demo = space?.scope === "demo",
    scope = space?.scope || "local";
  const sync = useSync(space, setSpace, !!edit || !!panel || busy);
  function open(record?: Item) {
    if (
      record &&
      sync.active?.view.conflicts.some((c) => c.entity === record.id)
    ) {
      setEditing(undefined);
      show("sync");
      return;
    }
    setEditing(record);
  }
  function navigate(p: number) {
    go(p);
    search("");
    assign("");
    filter("");
    arch(false);
    toggle(false);
    schedule(false);
    window.scrollTo(0, 0);
  }
  function enter(s: Space) {
    setSpace(s);
    groupBy("status");
    remember(s.scope);
    if (s.scope === "local") existsSet(true);
    navigate(0);
    show("");
    preview(undefined);
    fail("");
    changed(false);
  }
  async function run(fn: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function choose(k: Scope) {
    await run(async () => {
      let s = await read(k);
      if (!s && k === "demo")
        s = await write(
          create(
            "折页阅读器",
            "完成离线阅读闭环，准备第一轮小范围试用。",
            true,
          ),
        );
      if (s) enter(s);
      else show("create");
    });
  }
  useEffect(() => {
    void run(async () => {
      const local = await read("local").catch((e) => {
        startupFailure(true);
        throw e;
      });
      existsSet(!!local);
      let k;
      try {
        k = localStorage.getItem(last);
      } catch {}
      if (k === "local" && local) enter(local);
      if (k === "demo") {
        const d = await read("demo");
        if (d) enter(d);
      }
    }).finally(() => readySet(true));
    window.addEventListener("resize", () => {
      if (window.innerWidth > 800) toggle(false);
    });
    const online = () => net(!navigator.onLine);
    window.addEventListener("online", online);
    window.addEventListener("offline", online);
    if (packaged) return;
    window.addEventListener("beforeinstallprompt", (e) => {
      e.preventDefault();
      offer(e as Install);
    });
    window.addEventListener("appinstalled", () => offer(undefined));
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("./sw.js")
        .then((reg) => {
          const check = () => {
            if (reg.waiting && navigator.serviceWorker.controller)
              upgrade(true);
          };
          check();
          reg.addEventListener("updatefound", () =>
            reg.installing?.addEventListener("statechange", check),
          );
          navigator.serviceWorker.ready.then(() => cache(true));
        })
        .catch(() => fail("离线缓存失败，请联网后重新打开。"));
    }
  }, []);
  useEffect(() => {
    if (!space) return;
    const refresh = () => {
      if (!document.hidden)
        read(scope)
          .then((s) => {
            if (s && s.rev !== space.rev) {
              if (edit || panel) changed(true);
              else setSpace(s);
            }
          })
          .catch((e) => fail(message(e)));
    };
    window.addEventListener("focus", refresh);
    const unsubscribe = subscribe(refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      unsubscribe();
    };
  }, [space, edit, panel]);
  useEffect(() => {
    function keyboard(e: KeyboardEvent) {
      if (edit || panel || e.isComposing) return;
      if (e.key === "Escape") toggle(false);
      if (
        menu ||
        !space ||
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        /INPUT|SELECT|TEXTAREA/.test((e.target as HTMLElement).tagName)
      )
        return;
      if (e.key === "/") {
        e.preventDefault();
        if (!input.current) navigate(1);
        requestAnimationFrame(() => input.current?.focus());
      }
      if (e.key.toLowerCase() === "n") {
        e.preventDefault();
        add();
      }
    }
    window.addEventListener("keydown", keyboard);
    return () => window.removeEventListener("keydown", keyboard);
  });
  const all = space?.items || [],
    project = all.find((x) => x.kind === "project")!;
  const list = (kind: Kind, archived = false) =>
    all.filter((x) => x.kind === kind && !!x.f.archived === archived);
  const tasks = list("task"),
    members = list("member"),
    notes = list("note");
  const find = (key: string) => all.find((x) => x.id === key);
  const name = (key: string) => find(key)?.f.title || "未分配";
  const num = (x: Item) =>
    "T-" +
    String(all.filter((y) => y.kind === "task").indexOf(x) + 1).padStart(
      3,
      "0",
    );
  const done = tasks.filter((x) => x.f.status === states[3]).length;
  const percent = tasks.length ? Math.round((done / tasks.length) * 100) : 0;
  const kind = kinds[page];
  function add() {
    open(
      item(kind, "", kind === "note" ? { status: "讨论中", date: day() } : {}),
    );
  }
  async function load() {
    const s = await read(scope);
    if (!s) throw Error("找不到本地项目");
    return s;
  }
  async function save(s: Space) {
    const data = await write(s, s.rev);
    setSpace(data);
    changed(false);
    mark("已保存到本机");
  }
  function backup(s: Space) {
    downloadJson(s, "dieji-" + s.scope + "-" + day() + ".json");
  }
  const pickFile = (
    <label className="upload">
      <Upload />
      从备份恢复
      <input
        type="file"
        accept=".json,application/json"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file)
            void run(async () => {
              preview(undefined);
              const data = validate(JSON.parse(await file.text()), scope);
              preview(data);
              show("backup");
            });
        }}
      />
    </label>
  );
  const warning = error && (
    <div role="alert">
      <span>{error}</span>
      <button onClick={() => fail("")}>知道了</button>
    </div>
  );
  const dialogs = (
    <>
      {edit && space && (
        <Editor
          key={edit.id}
          base={edit}
          space={space}
          close={() => open(undefined)}
          open={open}
          load={load}
          save={save}
        />
      )}
      {panel && (
        <Modal
          close={() => {
            if (!busy) {
              show("");
              preview(undefined);
              fail("");
            }
          }}
          label={
            (
              {
                create: "创建本地项目",
                backup: "数据与备份",
                sync: "数据与同步",
                switch: "切换工作区",
                install: appInfo,
              } as Record<string, string>
            )[panel]
          }
        >
          <div className="settings">
            {warning}
            {panel === "create" && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const data = new FormData(e.currentTarget);
                  void run(async () =>
                    enter(
                      await write(
                        create(
                          String(data.get("title")).trim(),
                          String(data.get("goal")),
                        ),
                      ),
                    ),
                  );
                }}
              >
                <label>
                  项目名称
                  <input
                    name="title"
                    required
                    autoFocus
                    maxLength={100}
                    pattern=".*\S.*"
                    placeholder="你的项目叫什么？"
                  />
                </label>
                <label>
                  当前目标
                  <textarea name="goal" placeholder="这次迭代准备交付什么？" />
                </label>
                <button className="primary" disabled={busy}>
                  创建项目
                  <ArrowRight />
                </button>
              </form>
            )}
            {panel === "switch" && (
              <>
                <button
                  className="outline"
                  disabled={busy}
                  onClick={() => choose("local")}
                >
                  <HardDrive />
                  {exists ? "进入本地项目" : "创建我的项目"}
                </button>
                <button
                  className="outline"
                  disabled={busy}
                  onClick={() => choose("demo")}
                >
                  <BookOpen />
                  体验示例项目
                </button>
                {!exists && (
                  <button
                    onClick={() => {
                      setSpace(undefined);
                      remember();
                      show("sync");
                    }}
                  >
                    <FolderSync />
                    从其他设备加入
                  </button>
                )}
                <p>两个工作区的记录与备份相互独立。</p>
              </>
            )}
            {panel === "sync" && !demo && (
              <SyncPanel
                data={sync.active}
                hasProject={!!space}
                error={sync.error}
                warn={sync.warn}
                update={(s) => {
                  if (!space) enter(s);
                  else {
                    setSpace(s);
                    changed(false);
                  }
                }}
                run={run}
                busy={busy}
              />
            )}
            {panel === "backup" && (
              <>
                <p>
                  {demo ? "示例" : "正式"}项目的 JSON
                  备份包含当前记录、附件和评论，不含连接授权与同步分支。请定期导出并妥善保管。
                  {!demo && "跨设备合并请使用「数据与同步」中的同步包。"}
                </p>
                {sync.active?.view.conflicts.length ? (
                  <p role="alert">
                    有未处理的冲突。完整保留所有版本请导出同步包。
                  </p>
                ) : null}
                {space && (
                  <button
                    className="outline"
                    onClick={() => run(async () => backup(await load()))}
                  >
                    <Download />
                    导出 JSON 备份
                  </button>
                )}
                {pickFile}
                {space && (
                  <button
                    onClick={() =>
                      run(async () => {
                        const s = await read(scope, "previous");
                        if (!s) throw Error("还没有恢复前的副本");
                        preview(s);
                      })
                    }
                  >
                    <History />
                    查看上次恢复前的副本
                  </button>
                )}
                {restore && (
                  <section>
                    {!demo && (
                      <p>
                        恢复会创建独立分支，并断开原同步连接。原目录不会被修改。
                      </p>
                    )}
                    <h3>
                      {restore.items.find((x) => x.kind === "project")!.f.title}
                    </h3>
                    <p>
                      {restore.items.length} 条记录。
                      {space
                        ? "将替换当前项目，自动保留一份恢复前的副本。"
                        : "将恢复到本地工作区。"}
                    </p>
                    <button
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        run(async () =>
                          enter(await write(restore, space?.rev, true)),
                        )
                      }
                    >
                      确认恢复
                    </button>
                  </section>
                )}
              </>
            )}
            {panel === "install" && packaged && (
              <>
                <Brand />
                <p>
                  {platform === "windows" ? "Windows" : "Android"} 体验版 · v
                  {version}
                </p>
                <p>
                  应用和项目保存在本机，断网也能使用。网页版与此应用各自保存数据。
                </p>
                <p>
                  从网页版迁移时，在原项目中选择「数据与同步 →
                  导出同步包」，再在此应用的开始页选择「从其他设备加入」。
                </p>
                <p>
                  更换设备或卸载前请先导出备份。同步包会保留完整的修改历史和附件。
                </p>
                <a
                  href="https://github.com/Lain-coder/dieji"
                  target="_blank"
                  rel="noreferrer"
                >
                  查看开源项目 ↗
                </a>
                <LicenseNotices />
              </>
            )}
            {panel === "install" && !packaged && (
              <>
                <p>
                  {cached
                    ? "离线资源已就绪。"
                    : "正在准备离线资源，请保持连接。"}
                </p>
                {install && (
                  <button
                    className="primary"
                    onClick={() =>
                      void install.prompt().then(() => offer(undefined))
                    }
                  >
                    立即安装
                  </button>
                )}
                <p>
                  电脑 Chrome 或 Edge 中使用地址栏的安装按钮。安卓在 Chrome
                  菜单中选择「安装应用」。iPhone 或 iPad 使用 Safari
                  分享菜单里的「添加到主屏幕」。
                </p>
                <p>
                  手机可访问{" "}
                  <a
                    href="https://lain-coder.github.io/dieji/"
                    target="_blank"
                    rel="noreferrer"
                  >
                    迭记网页版
                  </a>
                  。不同地址的本地数据相互独立。跨版本迁移请先导出
                  JSON，同步包仅用于支持同步的版本。
                </p>
              </>
            )}
          </div>
        </Modal>
      )}
    </>
  );
  if (!ready) return <Empty>正在打开本地工作区…</Empty>;
  if (!space)
    return (
      <main className="welcome">
        <div>
          <Brand />
          <h1>打开工作区</h1>
          <p>项目保存在这台设备上，离线也能继续工作。</p>
          <button
            className="choice"
            disabled={busy}
            onClick={() => choose("local")}
          >
            <span>{exists ? <HardDrive /> : <Plus />}</span>
            <div>
              {exists ? "继续本地项目" : "创建我的项目"}
              <small>
                {exists ? "打开上次保存的工作区" : "从空白项目开始"}
              </small>
            </div>
            <ArrowRight />
          </button>
          <button
            className="choice"
            disabled={busy}
            onClick={() => choose("demo")}
          >
            <span>
              <BookOpen />
            </span>
            <div>
              体验示例项目<small>探索「折页阅读器」，与正式数据隔离</small>
            </div>
            <ArrowRight />
          </button>
          <div className="line">
            {!exists && pickFile}
            <button onClick={() => show("install")}>
              {packaged ? <Info /> : <MonitorDown />}
              {appInfo}
            </button>
          </div>
          {failedStartup && (
            <button
              className="outline"
              disabled={busy}
              onClick={() => run(async () => backup(await recoveryCopy()))}
            >
              导出迁移前的原始数据
            </button>
          )}
          {!exists && (
            <button className="welcomeSync" onClick={() => show("sync")}>
              <FolderSync />
              从其他设备加入
            </button>
          )}
          {!panel && warning}
          {dialogs}
        </div>
      </main>
    );
  function avatar(x: Item) {
    return (
      <span title={x.f.title} className={"avatar a" + (members.indexOf(x) % 3)}>
        {x.f.title.slice(0, 1)}
      </span>
    );
  }
  function row(x: Item) {
    const f = x.f,
      t = x.kind === "task",
      m = x.kind === "member",
      a = x.kind === "asset";
    const owner = find(f.owner);
    return (
      <button className="row" key={x.id} onClick={() => open(x)}>
        {t ? (
          <Status s={f.status} />
        ) : m ? (
          avatar(x)
        ) : a ? (
          <FileText />
        ) : f.status === "已确认" ? (
          <Milestone className="accent" />
        ) : (
          <MessageCircle />
        )}
        {t && <small className="number">{num(x)}</small>}
        <span className="grow">
          <span>{f.title}</span>
          {!t && (
            <small>
              {m
                ? f.role || "未填写分工"
                : a
                  ? (f.module || "未分类") +
                    " · " +
                    x.versions.length +
                    " 个版本"
                  : (f.date || stamp(x.logs[0].at)) +
                    (f.by ? " · " + f.by : "")}
            </small>
          )}
        </span>
        {sync.active?.view.conflicts.some((c) => c.entity === x.id) && (
          <small className="alertDot">待处理冲突</small>
        )}
        {t && notes.some((n) => n.f.task === x.id) && <Link2 className="sub" />}
        {t && (
          <>
            {page === 1 && <small className="module">{f.module}</small>}
            <small
              className={
                f.end && f.end < day() && f.status !== "已完成" ? "late" : ""
              }
            >
              {f.end?.slice(5).replace("-", "/")}
            </small>
            {owner ? avatar(owner) : <span className="avatar">–</span>}
          </>
        )}
        {!t && (
          <small className={f.status === "已确认" || f.current ? "accent" : ""}>
            {m
              ? tasks.filter((t) => t.f.owner === x.id).length + " 项任务"
              : a
                ? f.current
                  ? "采用 " + f.current
                  : "未采用"
                : f.status}
          </small>
        )}
      </button>
    );
  }
  const shown = list(kind, archive).filter(
    (x) =>
      (!owner || (x.f.owner || "-") === owner) &&
      (!status || x.f.status === status) &&
      [
        ...Object.values(x.f),
        name(x.f.owner),
        num(x),
        ...x.versions.map((v) => v.label + " " + v.body),
      ]
        .join(" ")
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const groups = new Map<string, Item[]>();
  for (const x of shown) {
    const key =
      page === 1 && group
        ? group === "owner"
          ? name(x.f.owner)
          : x.f[group] || "未分类"
        : "全部";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(x);
  }
  const history = all
    .flatMap((x) =>
      x.logs
        .filter(
          (l) =>
            !l.comment &&
            (l.decision ||
              (x.kind === "task" &&
                (l.transition?.to === "已完成" ||
                  (!l.transition &&
                    /^(创建任务 · 已完成|修改 状态 [^ ]+ → 已完成)/.test(
                      l.text,
                    ))))),
        )
        .map((l) => ({ x, l })),
    )
    .sort((a, b) => b.l.at.localeCompare(a.l.at));
  const planned = tasks
    .slice()
    .sort((a, b) =>
      (a.f.start || a.f.end || "9999").localeCompare(
        b.f.start || b.f.end || "9999",
      ),
    );
  const dates = Array.from({ length: 14 }, (_, i) => day(i - 3));
  const active = tasks
    .filter((t) => t.f.status !== "已完成")
    .sort(
      (a, b) =>
        ["进行中", "待验收", "待处理", "已暂停"].indexOf(a.f.status) -
        ["进行中", "待验收", "待处理", "已暂停"].indexOf(b.f.status),
    );
  function heading(label: string, p: number) {
    return (
      <button className="heading" onClick={() => navigate(p)}>
        {label}
        <ChevronRight />
      </button>
    );
  }
  return (
    <div className={"shell " + (menu ? "expanded" : "")}>
      {menu && (
        <button
          className="shade"
          aria-label="收起菜单"
          onClick={() => toggle(false)}
        />
      )}
      <aside>
        <Brand />
        <button
          className="switch"
          onClick={() => {
            toggle(false);
            show("switch");
          }}
        >
          <span className="projectIcon">{project.f.title.slice(0, 1)}</span>
          <span className="grow">{project.f.title}</span>
          <ChevronsUpDown />
        </button>
        <nav>
          {pages.map((p, i) => {
            const Icon = icons[i];
            return (
              <button
                key={p}
                aria-current={page === i ? "page" : undefined}
                onClick={() => navigate(i)}
              >
                <Icon />
                {p}
                {i === 1 && <small>{active.length}</small>}
              </button>
            );
          })}
        </nav>
        <div className="bottom">
          {!demo && (
            <button
              aria-label="数据与同步"
              onClick={() => {
                toggle(false);
                show("sync");
              }}
            >
              <FolderSync />
              数据与同步
              {sync.active?.view.conflicts.length ? (
                <b className="alertDot">{sync.active.view.conflicts.length}</b>
              ) : null}
            </button>
          )}
          <button
            onClick={() => {
              toggle(false);
              show("backup");
            }}
          >
            <Database />
            数据与备份
          </button>
          <button
            onClick={() => {
              toggle(false);
              show("install");
            }}
          >
            {packaged ? <Info /> : <MonitorDown />}
            {appInfo}
          </button>
          <small>
            {offline ? <CloudOff /> : <HardDrive />}
            {offline ? "离线工作" : cached ? "离线可用" : "准备离线资源中"}
          </small>
        </div>
      </aside>
      <main inert={menu}>
        <header>
          <button
            className="mobile"
            aria-expanded={menu}
            aria-label="菜单"
            onClick={() => toggle(true)}
          >
            <PanelLeft />
          </button>
          <strong>{pages[page]}</strong>
          {demo && (
            <button className="demo" onClick={() => show("switch")}>
              示例项目
            </button>
          )}
          <span />
          <small
            className="save"
            title={
              sync.status
                ? "已保存到本机 · " + sync.status
                : offline
                  ? "离线工作 · 已保存到本机"
                  : "已保存到本机"
            }
          >
            {offline ? <CloudOff /> : <CheckCheck />}
            {sync.status
              ? "已保存 · " + sync.status
              : offline
                ? "离线 · 已保存"
                : saved || "已保存到本机"}
          </small>
          <button className="primary" title="快捷键 N" onClick={add}>
            <Plus />
            新建{types[kind]}
          </button>
        </header>
        <div className="content">
          {(sync.active?.view.conflicts.length || sync.error) && !demo ? (
            <button className="syncNotice" onClick={() => show("sync")}>
              <FolderSync />
              {sync.status} · 查看数据与同步
              <ChevronRight />
            </button>
          ) : null}
          {!panel && warning}
          {update && <p>有新版本，请保存后关闭全部迭记窗口再打开。</p>}
          {stale && !edit && (
            <button onClick={() => choose(scope)}>
              <RefreshCw />
              载入其他窗口的更改
            </button>
          )}
          {page === 0 ? (
            <>
              <section className="intro">
                <div className="title">
                  <h1>{project.f.title}</h1>
                  <button aria-label="编辑项目" onClick={() => open(project)}>
                    <Pencil />
                  </button>
                </div>
                <p>
                  {project.f.goal || "添加当前目标，让每一次迭代都有方向。"}
                </p>
                <div className="line">
                  {project.f.phase && (
                    <span className="phase">
                      <Milestone />
                      {project.f.phase}
                    </span>
                  )}
                  <button onClick={() => navigate(5)}>
                    {members.slice(0, 4).map((x) => (
                      <span key={x.id}>{avatar(x)}</span>
                    ))}
                    {members.length} 位成员
                  </button>
                </div>
              </section>
              <section className="progress">
                <div className="line">
                  <strong>任务进度</strong>
                  <small>
                    {done} / {tasks.length} 已完成
                  </small>
                  <span className="grow" />
                  <b>{percent}%</b>
                </div>
                <div className="bar">
                  {[3, 2, 1, 0, 4].map((i) => (
                    <span
                      key={i}
                      className={"bg" + i}
                      style={{
                        width:
                          (tasks.filter((t) => t.f.status === states[i])
                            .length /
                            (tasks.length || 1)) *
                            100 +
                          "%",
                      }}
                    />
                  ))}
                </div>
                <div className="legend">
                  {states.map((s) => (
                    <button
                      key={s}
                      onClick={() => {
                        navigate(1);
                        filter(s);
                      }}
                    >
                      <Status s={s} />
                      {s} {tasks.filter((t) => t.f.status === s).length}
                    </button>
                  ))}
                </div>
              </section>
              <div className="columns">
                <section>
                  {heading("当前任务", 1)}
                  {active.slice(0, 7).map(row)}
                  {!active.length && (
                    <Empty>
                      {tasks.length
                        ? "任务已全部完成"
                        : "点击「新建任务」开始安排工作"}
                    </Empty>
                  )}
                </section>
                <section>
                  {heading("近期讨论与决策", 3)}
                  {notes
                    .sort((a, b) => b.logs[0].at.localeCompare(a.logs[0].at))
                    .slice(0, 4)
                    .map(row)}
                  {!notes.length && <Empty>还没有讨论记录</Empty>}
                  {heading("最近资料", 4)}
                  {list("asset")
                    .sort((a, b) => b.logs[0].at.localeCompare(a.logs[0].at))
                    .slice(0, 3)
                    .map(row)}
                  {!list("asset").length && <Empty>还没有资料</Empty>}
                </section>
              </div>
            </>
          ) : page === 2 ? (
            <>
              <div className="tabs">
                <button aria-pressed={!plan} onClick={() => schedule(false)}>
                  <History />
                  开发历程
                </button>
                <button aria-pressed={plan} onClick={() => schedule(true)}>
                  <CalendarDays />
                  计划安排
                </button>
              </div>
              {plan ? (
                planned.length ? (
                  <>
                    <div className="calendarStrip">
                      <strong>任务计划</strong>
                      <div className="days">
                        {dates.map((d) => (
                          <small key={d} className={d === day() ? "today" : ""}>
                            {d === day() ? "今" : d.slice(-2)}
                          </small>
                        ))}
                      </div>
                    </div>
                    {planned.map((x) => {
                      const a = x.f.start || x.f.end,
                        b = x.f.end || x.f.start;
                      return (
                        <div className="plan" key={x.id}>
                          <div>
                            {row(x)}
                            <small>
                              {x.f.start || "未定"} → {x.f.end || "未定"}
                            </small>
                          </div>
                          <div className="days" aria-hidden="true">
                            {dates.map((d) => (
                              <span
                                key={d}
                                className={
                                  a && d >= a && d <= b
                                    ? "bg" + states.indexOf(x.f.status)
                                    : d === day()
                                      ? "today"
                                      : ""
                                }
                              />
                            ))}
                          </div>
                        </div>
                      );
                    })}
                  </>
                ) : (
                  <Empty>暂无任务计划</Empty>
                )
              ) : history.length ? (
                history.map(({ x, l }, i) => (
                  <button key={i} className="event" onClick={() => open(x)}>
                    <small>{stamp(l.at)}</small>
                    {l.decision ? <Milestone /> : <CircleCheck />}
                    <div>
                      {l.decision?.title || x.f.title}
                      <small>
                        {l.text}
                        {l.decision?.major ? " · 重大决策" : ""}
                      </small>
                    </div>
                  </button>
                ))
              ) : (
                <Empty>完成任务或确认决策后，这里会留下记录。</Empty>
              )}
            </>
          ) : (
            <>
              <div className={"filters " + (page >= 4 ? "compact" : "")}>
                <label className="search">
                  <Search />
                  <input
                    ref={input}
                    type="search"
                    aria-label="搜索"
                    placeholder={"搜索" + types[kind] + "…"}
                    value={query}
                    onChange={(e) => search(e.target.value)}
                  />
                  <kbd>/</kbd>
                </label>
                {(page === 1 || page === 3) && (
                  <select
                    aria-label="状态筛选"
                    value={status}
                    onChange={(e) => filter(e.target.value)}
                  >
                    <option value="">全部状态</option>
                    {(page === 1 ? states : ["讨论中", "待确认", "已确认"]).map(
                      (s) => (
                        <option key={s}>{s}</option>
                      ),
                    )}
                  </select>
                )}
                {page === 1 && (
                  <>
                    <select
                      aria-label="负责人筛选"
                      value={owner}
                      onChange={(e) => assign(e.target.value)}
                    >
                      <option value="">全部负责人</option>
                      <option value="-">未分配</option>
                      {list("member")
                        .concat(list("member", true))
                        .map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.f.title}
                          </option>
                        ))}
                    </select>
                    <select
                      aria-label="分组"
                      value={group}
                      onChange={(e) => groupBy(e.target.value)}
                    >
                      <option value="status">按状态分组</option>
                      <option value="owner">按负责人分组</option>
                      <option value="module">按模块分组</option>
                      <option value="">不分组</option>
                    </select>
                  </>
                )}
                <button
                  aria-label="归档记录"
                  title="归档记录"
                  aria-pressed={archive}
                  onClick={() => arch(!archive)}
                >
                  <Archive />
                  {archive && "已归档"}
                </button>
              </div>
              {!shown.length && (
                <Empty>
                  {query || status || owner
                    ? "没有匹配的记录，请调整筛选条件。"
                    : archive
                      ? "没有已归档记录"
                      : "还没有" + types[kind] + "，点击右上角新建。"}
                </Empty>
              )}
              {Array.from(groups).map(([key, items]) =>
                items?.length ? (
                  <details open className="group" key={key}>
                    <summary>
                      <ChevronDown />
                      {key}
                      <small>{items.length}</small>
                    </summary>
                    {items.map(row)}
                  </details>
                ) : null,
              )}
            </>
          )}
        </div>
      </main>
      {dialogs}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
