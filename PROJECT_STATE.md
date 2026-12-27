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
