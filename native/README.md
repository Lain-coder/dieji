# 迭记独立客户端体验版

客户端与 v0.2.0 网页版共用 React 界面、业务逻辑和同步协议。应用窗口内置全部资源，不从 GitHub Pages 加载，也不启动本地服务器。客户端不注册 Service Worker，升级随应用包完成。普通网页构建仍使用原有 PWA 流程。

## 运行和迁移

Windows x64 双击 EXE 即可，使用系统 WebView2。Android 9 及以上安装 APK，从桌面打开「迭记」，需要 110 或更新的系统 WebView。没有 iOS 构建。Windows 体验包没有 Authenticode 签名。Android 包使用本机生成的体验签名。

三个客户端分别保存数据。需要接续同一项目时，在已有项目的「数据与同步」中导出同步包，传到另一端，在空白工作区选择「从其他设备加入」，检查后加入项目。之后交换修改用「导入同步包」和「确认合并」。普通 JSON 恢复会创建独立分支。同步包包含明文历史和附件，不要公开上传。

## 本地构建

在仓库根目录执行。需要 Windows x64、PowerShell 7、Node.js 和已安装的 npm 依赖。先运行 `npm ci` 和 `npx tsc --noEmit`。已有开发环境不需要重新安装依赖。两套客户端共用 `work/native` 下的临时资源，请顺序构建。客户端构建不改动 `dist`。

- Android 使用 JDK 21。执行 `./native/build-android.ps1 -Jdk $env:JAVA_HOME`。首次获取固定版本的 AAPT2、D8、apksig 和 API 35 编译参考，逐个校验 SHA-256。编译参考为 Robolectric android-all，仅用于资源链接和编译，不会打入 APK。打包时验证资源对齐、文件列表、签名和 10 MiB 分块写入。
- Windows 使用 .NET 10 SDK。执行 `./native/build-windows.ps1`。默认优先读取 `work/native/sdk/dotnet.exe`，也可以用 `-DotNet` 指定路径。首次还原 Microsoft.Web.WebView2 及运行时，之后依赖不变可用 `-NoRestore` 离线重建。构建脚本把依赖声明一起内嵌。
- 产物在 `outputs`，不入库。Windows 单文件打包包含 .NET，运行需要[微软 WebView2 运行时](https://developer.microsoft.com/microsoft-edge/webview2/)。Android 体验包标识为 `io.github.laincoder.dieji.preview`。正式分发前另行规划签名、升级、标识和迁移。

**保留本地的 `work/native/signing`。** 首次构建生成独立预览证书和仅当前 Windows 用户可解锁的 DPAPI 文件。丢失密钥将无法用同一身份覆盖安装。禁止将该目录、签名口令、用户档案或导出的项目提交、公开或加入源码压缩包。不要对整个 `work` 执行清理。

## 宿主边界

- `node build.mjs --native` 生成平台资源和图标。平台差异由 `src/client.ts` 提供，数据格式仍是 `dieji-1` 和 `dieji-sync-1`。
- Windows 使用 WinForms 和 WebView2。仅响应 `https://workspace.dieji.invalid/` 下列明的内嵌资源。用户档案位于 `%LOCALAPPDATA%\Dieji\Preview\WebView2`。关闭有草稿的编辑器需要确认。导出通过系统保存框，目录同步按运行时能力显示。
- Android 使用系统 WebView，在应用内拦截 `https://appassets.androidplatform.net/` 下的资源。清单不申请网络或存储权限。通过系统文档选择器读取和创建文件，导出按 48 KiB 分块传递。Android 仅提供手动同步包。独立应用不会自行读取网页数据。
- 两端只在用户点击并确认外部链接后交给系统浏览器。不要改动现有宿主的本地来源或标识，否则已有数据可能不可见。

## 验证

构建后执行 `node native/tests/windows.mjs --exchange`。测试使用临时 WebView2 数据目录和绑定回环地址的调试端口，仅对本次测试进程生效。检查应用启动、草稿保护、重开、系统另存为、附件、双向同步和离线加载。需要系统 WebView2、PowerShell 7 和 Chrome。未指定 `--exchange` 时仅运行 Windows 部分。

`node native/tests/android-bridge.mjs` 使用 Chrome 模拟 390×844 界面和文档消息通道，不能代替 Android 系统验收。真机上还需检查安装、飞行模式冷启动、系统返回、输入法、文件选择器、进程回收和同签名升级。操作已有项目之前先导出备份。

实现参考 [WebView2 本地内容](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/working-with-local-content)、[.NET 单文件发布](https://learn.microsoft.com/en-us/dotnet/core/deploying/single-file/overview)、[Android WebView 本地内容](https://developer.android.com/develop/ui/views/layout/webapps/load-local-content) 和 [Android 命令行构建](https://developer.android.com/build/building-cmdline)。
