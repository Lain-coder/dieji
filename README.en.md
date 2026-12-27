# Dieji · 迭记

[Public version](https://lain-coder.github.io/dieji/) · [中文](README.md) · [MIT](LICENSE)

**Client preview** · [Windows x64 EXE](https://github.com/Lain-coder/dieji/releases/download/v0.2.0-native-preview.1/Dieji-0.2.0-Windows-x64-preview.exe) · [Android APK](https://github.com/Lain-coder/dieji/releases/download/v0.2.0-native-preview.1/Dieji-0.2.0-Android-preview.apk) · [Release notes and checksums](https://github.com/Lain-coder/dieji/releases/tag/v0.2.0-native-preview.1)

The portable Windows executable is unsigned. The Android preview is signed with a preview key and awaits testing on a physical device. Each app has its own local workspace. To bring an existing project across, export a sync file from the original device and select **从其他设备加入** on the new device.

Dieji is a local-first project notebook for independent developers and small teams. Follow a task back to the discussion that shaped it and see the exact material version used when the decision was confirmed. The current interface is in Simplified Chinese.

![Project overview with fictional demo records](docs/overview.png)

## Sync in v0.2.0

Open [Dieji](https://lain-coder.github.io/dieji/) on your computer or phone. Back up the original workspace via **数据与备份** before upgrading. Once the update is ready, save changes, close all Dieji tabs and windows, then reopen the same address. Keep your site data. The first launch upgrades the local project database to version 2. To go back to v0.1, use a separate origin and the original JSON backup.

For a separate local installation, unzip the app bundle and launch `preview.cmd` or `node serve.mjs --preview` at http://127.0.0.1:41741/. This origin is isolated from port 41740 and GitHub Pages.

Choose **数据与同步** to export a .dieji.json sync package. Use **从其他设备加入** on a second device to join the same project history. Import a new package to merge changes back. A regular JSON restore starts a separate history and disconnects the current folder. Supported desktop browsers can exchange changes through a dedicated directory, including a locally mirrored cloud folder. Automatic checks are opt-in and run in the foreground. Sync files include unencrypted history and attachments. Share only with trusted people. See the [sync guide in Chinese](docs/SYNC.md).

## Try it

Choose **体验示例项目** to explore the fictional reader project or **创建我的项目** for a blank workspace. The two use separate IndexedDB databases. Install from Chrome or Edge, or use Safari's Share menu on iOS to add it to your home screen. Wait for **离线可用** before going offline.

Your data stays in the current browser profile and origin. There is no account or live team sync. Names and confirmations are manual records. Export from **数据与备份** before changing devices, clearing browser data or moving from localhost. JSON backups contain unencrypted files and comments. A link records an address, not a copy of its content.

## Development

Use Node.js 22+ with npm. Run `npm ci`, `npm run build`, then `npm start`. Open http://127.0.0.1:41740/ and run `npm test` and `node update-test.mjs` in a second terminal with Chrome installed. For a separate preview run `node serve.mjs --preview` and set `DIEJI_PREVIEW=1` in the test terminal. Run `node update-test.mjs <path-to-old-dist>` to check migration from 0.1. Host the contents of dist/ on a dedicated HTTPS origin for your own installation.

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Roadmap](PLAN.md) · [Dependency notices](THIRD_PARTY_NOTICES.md)
