# 接续开发
先读 AGENTS.md 与 PROJECT_STATE.md，确认本仓库根目录。远程为 Lain-coder/dieji，无服务密钥或外部数据库。不要引入旧工程的上下文或真实数据。
- src/model.ts 定义格式、示例、字段合并及恢复校验。记录 ID 与版本号构成快照引用，禁止原地修改旧版本。
- src/store.ts 管理两个 IndexedDB、事务版本检查和恢复副本。epoch 在恢复时更换，避免历史草稿写入恢复后的工作区。
- src/app.tsx 为启动、导航、列表、计划和备份。src/editor.tsx 负责表单、确认、附件、冲突与历史。src/app.css 为响应式样式。
- build.mjs 构建静态文件和图标，按内容注入 sw.js 缓存版本。serve.mjs 只提供白名单文件。保持来源 http://127.0.0.1:41740/ 稳定。
- 验收步骤见 README.md。运行安装测试前确认使用临时浏览器配置。更新后关闭所有旧窗口。任何迁移前先备份，不直接改用户库。
- 交付 zip 只含运行文件。源代码在仓库根目录，输出与浏览器资料被 Git 忽略。无 npm 的开发环境可从官方分发安装 Node.js LTS 与 npm。
