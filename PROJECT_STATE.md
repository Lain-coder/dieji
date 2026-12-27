# 迭记 v0.2.0

本版基于 v0.1.0-beta.1（5904564），以 main 和标签 v0.2.0 为准。[GitHub Pages](https://lain-coder.github.io/dieji/) 通过 main 上的 GitHub Actions 构建和部署。发布后在 Actions 核对部署结果和静态资源，后续发布需明确授权。

## 功能
React 19、严格 TypeScript、esbuild、IndexedDB 和静态 PWA。六个栏目继续使用原有业务模型。新增同步包合并、桌面目录同步、待发队列、附件内容去重、多窗口协调与冲突处理。对象存储驱动使用可替换的条件读写接口，仅做模拟测试。没有外部服务或用户账号。

## 存储与回退
正式库 dieji-v1-local 升为 IndexedDB 版本 2，示例库 dieji-v1-demo 保持版本 1。工作区 JSON 格式 dieji-1，交换包 dieji-sync-1。旧程序无法直接访问已升级的库。先导出 JSON，用独立来源测试回退，禁止删除实际用户库。详细规则见 docs/SYNC.md。

## 验证
npm run build、npm test、node update-test.mjs、node install-test.mjs。自动化使用临时 Chrome，目录测试使用浏览器私有文件系统。尚未验证真实网盘客户端、手机真机和第三方 OAuth。部署路径 /dieji/ 需设置 DIEJI_BASE_PATH。

本地 Chrome 验收通过。0.1 项目、附件及确认快照在缓存升级后断网启动，导出 JSON 与升级前逐项一致，快照下载内容匹配。已验证迁移写入失败回滚、拒绝目录授权、接口缺失降级、跨浏览器离线冲突与重放。使用旧版 dist 时附加运行 `node update-test.mjs <旧版dist目录>`。示例和正式库继续隔离。

使用 preview.cmd 可在 41741 独立预览。工作区根目录的旧版 dist 如仍在为 41740 提供服务，构建前先隔离目录，避免影响原环境。

## 独立客户端体验版

`feature/native-preview` 从公开的 v0.2.0（cf89eae）分出。[首个体验版](https://github.com/Lain-coder/dieji/releases/tag/v0.2.0-native-preview.1) 对应提交 cb0345c，Releases 提供 Windows x64 免安装单文件 EXE 和 Android 9+ 体验签名 APK。原网页版继续从 main 部署。两端嵌入同一套本地资源，按平台使用 WebView2 或 Android WebView。网页、桌面与手机使用独立数据目录，共用原有交换协议，迁移请从相同的同步包加入。

Windows 实测通过新建、取消关窗、保存重启、原生文件保存、附件核对和离线重载。Android 已验证签名、资源、10 MiB 分块写入与 390×844 界面模拟。已用真实 Windows 进程和模拟的 Android 消息端口双向传包并确认合并。尚未在 Android 系统上安装。Windows 无代码签名，Android 使用本机体验密钥。构建和验证见 [客户端说明](native/README.md)。
