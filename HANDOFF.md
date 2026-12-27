# 接续开发

先读 AGENTS.md、PROJECT_STATE.md 和 PLAN.md。公开仓库为 Lain-coder/dieji。客户端开发分支为 feature/native-preview，首个公开体验包对应 v0.2.0-native-preview.1（cb0345c）。推送 main 会发布 GitHub Pages，请按用户当轮的授权范围执行。仓库中不保存凭据、用户记录和同步目录。

## 代码入口

- src/model.ts 定义 dieji-1 数据格式、示例、编辑合并与备份校验。src/editor.tsx 管理评论、版本、正式确认及草稿保护。保留确认时的实际版本内容和标题。
- src/store.ts 分开示例库、正式库，管理旧库迁移、修订号检查、恢复副本、变更和待发队列。恢复时同时更换本机 epoch 和同步 stream。旧版 active 值保留作恢复，禁止当作最新项目读取。
- src/sync/protocol.ts 处理不可变操作、字段合并、冲突、确认快照与附件摘要。src/sync/contract.ts 定义驱动协议，providers.ts 注册连接流程，drivers.ts 完成拉取、写入与回执校验。directory.ts 为可用的目录驱动，objects.ts 是经模拟测试的条件写入适配层。
- src/app.tsx 负责启动、导航、项目、计划、备份和状态入口。src/sync/panel.tsx 负责连接、切换、导入预览与冲突处理。src/app.css 定义响应式样式。
- build.mjs 构建静态文件、图标和版本化的 sw.js。serve.mjs 仅服务 dist 白名单文件。41740 是常规地址，41741 是隔离预览。同一目录的运行服务会立即读到新的 dist，旧版仍在使用时请在独立目录构建。
- [native/README.md](native/README.md) 记录 EXE、APK 构建与验收。两个宿主位于 native/windows 和 native/android，使用 src/client.ts 区分平台。独立客户端构建不改动根目录 dist。保留原机 work/native/signing 中的体验密钥和保护文件，不得提交、打包或随缓存清理。

## 验证和后续

按 README.md 测试。有 v0.1 构建时，运行 `node update-test.mjs <旧版dist目录>`，同时核对旧项目导出和已确认快照附件下载。测试浏览器必须使用临时配置，文件夹测试通过浏览器私有目录完成。实际网盘、移动真机及第三方 API 仍需单独验收。

扩展驱动前读 docs/SYNC.md。先验证授权、条件写入或追加语义、限流、断开与未知版本，再开放入口。同步包和普通 JSON 的用途不同，禁止把普通恢复改成自动连接或推送。
