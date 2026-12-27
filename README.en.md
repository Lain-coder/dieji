# Dieji · 迭记

[Open Dieji](https://lain-coder.github.io/dieji/) · [中文](README.md) · [MIT](LICENSE)

Dieji is a local-first project notebook for independent developers and small teams. Follow a task back to the discussion that shaped it and see the exact material version used when the decision was confirmed. The current interface is in Simplified Chinese.

![Project overview with fictional demo records](docs/overview.png)

## Try it

Choose **体验示例项目** to explore the fictional reader project or **创建我的项目** for a blank workspace. The two use separate IndexedDB databases. Install from Chrome or Edge, or use Safari's Share menu on iOS to add it to your home screen. Wait for **离线可用** before going offline.

Your data stays in the current browser profile and origin. There is no account or live team sync. Names and confirmations are manual records. Export from **数据与备份** before changing devices, clearing browser data or moving from localhost. JSON backups contain unencrypted files and comments. A link records an address, not a copy of its content.

## Development

Use Node.js 22+ with npm. Run `npm ci`, `npm run build`, then `npm start`. Open http://127.0.0.1:41740/ and run `npm test` and `node update-test.mjs` in a second terminal with Chrome installed. Host the contents of dist/ on a dedicated HTTPS origin for your own installation.

[Contributing](CONTRIBUTING.md) · [Security](SECURITY.md) · [Roadmap](PLAN.md) · [Dependency notices](THIRD_PARTY_NOTICES.md)
