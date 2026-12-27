import type { Connection, Driver, Preview, ProviderConfig } from "./contract";
import {
  authorize,
  DirectoryDriver,
  pickDirectory,
  previewDirectory,
  supportsDirectory,
} from "./directory";
import { requireSync, type Journal } from "./protocol";

// Persistent configuration is separate from runtime access. No driver object,
// session or client credential belongs in a journal or a backup.
type Binding = {
  label: string;
  authorize(): Promise<void>;
  open(journal: Journal): Driver;
};
export type Provider = {
  name: string;
  description: string;
  connected: string;
  written: string;
  pickLabel: string;
  connectLabel: string;
  available(): boolean;
  select(): Promise<Connection>;
  bind(link: Connection): Binding;
  join?: { label: string; preview(): Promise<Preview> };
};
const registry: {
  [K in keyof ProviderConfig]: Provider & {
    select(): Promise<Extract<Connection, { kind: K }>>;
  };
} = {
  directory: {
    name: "文件夹同步",
    description:
      "选择空的专用文件夹，或由网盘同步的同项目目录。测试会写入、回读并移除一个临时文件。",
    connected:
      "文件写入指定目录。若目录由网盘管理，跨设备传输进度请在网盘中查看。",
    written: "已写入文件夹",
    pickLabel: "选择文件夹并测试",
    connectLabel: "连接此文件夹",
    available: supportsDirectory,
    select: async () => ({
      kind: "directory" as const,
      handle: await pickDirectory(),
      auto: false,
    }),
    bind(link) {
      requireSync(link.kind === "directory", "连接类型不符。");
      const { handle } = link;
      return {
        label: handle.name,
        authorize: () => authorize(handle),
        open: (journal) => new DirectoryDriver(handle, journal),
      };
    },
    join: { label: "选择已有文件夹", preview: previewDirectory },
  },
};

export function availableProviders(): Provider[] {
  return Object.values(registry).filter((provider) => provider.available());
}
export function providerFor(link: Connection): Provider | undefined {
  return Object.hasOwn(registry, link.kind) ? registry[link.kind] : undefined;
}
export function binding(link: Connection) {
  const provider = providerFor(link);
  requireSync(provider, "当前版本不支持此连接，请先导出同步包。");
  return provider.bind(link);
}
export async function prepare(provider: Provider, journal: Journal) {
  const link = await provider.select();
  requireSync(providerFor(link) === provider, "连接类型不符。");
  const driver = provider.bind(link).open(journal);
  try {
    const probe = await driver.probe(true);
    requireSync(
      probe.writable && probe.capabilities.includes("append"),
      "此服务不支持写入，未连接。",
    );
    if (Object.keys(journal.files).length)
      requireSync(
        driver.blobs && probe.capabilities.includes("blobs"),
        "此服务不支持项目中的附件，未连接。",
      );
    return link;
  } finally {
    await driver.disconnect();
  }
}
