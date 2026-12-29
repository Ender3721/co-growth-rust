# Android、iOS 和 macOS 本地版

三个客户端都把网页资源和 Rust 服务编入应用。首次启动可以直接点「暂不登录，直接使用」。工作台、卡片、联图、画布、构建空间和本机库支持断网使用。首次打开的语言跟随系统，可在首页或「设置 → 个性化」中更改。绿色、黑灰、自定义等样式沿用本地版原有界面设置。

- 访客资料库保存在应用私有目录。正常退出再打开仍可使用。卸载前请导出需要的文件。
- 登录要由用户在官网确认设备与同步范围。账号库与访客库分开。「网页版」工具会交给系统浏览器打开。移动预览版和 Mac 预览版仅在当前进程保留云端授权和模型密钥，结束进程后要再次登录或配置。
- 「打开图文档」先将文件复制到本机库。可通过系统文件选择器打开不超过 32 MB 的 `.cgraph` 或 `.cgraphx`。Android 与 iOS 也支持从系统文件管理器打开兼容的本地文件。若文件提供方没有提供可读的本地文件，请改用应用内选择器。
- 编辑只改变本机副本。使用「导出副本」选择保存位置。应用进入后台时会尝试保存当前编辑，请在关闭应用前查看保存状态。移除最近记录不删除设备里的原件。
- 仅应用内的数值回环地址提供本地界面。启动密钥只在应用与本地视图之间传递。请求会检查目标地址、来源、会话和模块权限。系统浏览器只接收明确允许的官网链接。

## 从源码构建

从仓库根目录运行，需要 Node.js 24、pnpm 11、较新的 Rust stable 和 rustup。Apple 构建固定使用 Node.js 24.16.0 和 pnpm 11.5.0。首次准备依赖需要联网。以下脚本只生成未签名候选，不会分发或安装到设备。

### Android

准备 JDK 17、Python 3.11+、Android SDK Platform 36、Build Tools 36.0.0 和 NDK 28.2.13676358。设置 `ANDROID_SDK_ROOT`，或使用 `--sdk` 指定目录。脚本默认构建 arm64 真机包，`--abi x86_64` 用于模拟器，`--abi both` 生成双架构包。

```sh
pnpm install --frozen-lockfile
rustup target add aarch64-linux-android x86_64-linux-android
python -X utf8 apps/native/android/build.py --abi both
```

输出位于 `target/native/android/`。脚本检查 JNI 入口、16 KiB 原生库及 APK 对齐，并输出 SHA-256。包名为 `cn.cogrowth.local`，与在线版独立。安装前需自行签名，升级时保持相同签名。

安卓本地版读取系统的联网状态。进入「卡片」，断开所有网络后，「语义宇宙」应显示「离线」或按偏好隐藏。恢复联网后，当前页面应重新显示网页版入口。打开入口只会跳转到官网，本机卡片仍留在本机。

### iOS 与 macOS

在已安装 Xcode 的 Mac 上运行。命令会准备对应 Rust 目标、编译网页、链接内核并检查产物架构。iOS 与 Mac 复用项目图标。第一次在 Xcode 打开 iOS 工程前，先运行对应脚本生成资源。

```sh
bash apps/native/apple/build.sh ios
bash apps/native/apple/build.sh simulator
bash apps/native/apple/build.sh macos
```

输出分别位于 `target/native/apple/{ios,simulator,macos}/`，包含应用目录和未签名 ZIP。iOS 真机包面向 iOS 16+，支持 iPhone 与 iPad。Mac 面向 macOS 13+，包含 Apple 芯片与 Intel 两种架构。真机分发还需要开发者自行签名。

需要交互调试时，打开 `apps/native/apple/CoGrowthLocal.xcodeproj` 并选择 `CoGrowth-iOS` 或 `CoGrowth-macOS`。保持主工程的 Web、Rust 版本一致。脚本不读取签名身份。

### Mac 文件和窗口

从访达打开 `.cgraph` 或 `.cgraphx`，也可以按 ⌘O 多选文件。每次打开都会在本机库建立独立副本，修改不会自动写回原文件。重名标签的编号也会显示在保存提示里。

- ⌘N 新建图文档，⇧⌘N 新建活图文档。
- ⌘S 保存当前内容，⇧⌘S 选择导出位置，⇧⌘D 在本机库中创建副本。
- ⌘W 关闭当前文档，⇧⌘W 关闭窗口。点程序坞图标可以重新打开。退出前逐页确认未保存的修改。

### Mac 会话协作

1. 在目标画布打开「协作」。让 Co-Growth 插件连接当前画布，复制插件返回的请求目录。也可以运行插件的 `client.py --target <项目绝对路径> desktop room request`，从 `request_directory` 获取路径。
2. 点「选择请求目录」，按 ⇧⌘G 粘贴完整路径，按回车并确认选中该文件夹。只选这个项目的目录。应用不会扫描其他项目。
3. 核对画布、项目名和路径。「只读」允许会话读取画布内容。「允许协作」还允许发消息、添加卡片与连线、修改独立节点。会话可能把内容发给使用的模型。
4. 用 ⌘ 回车发送，点「回复」保留上文。断开、退出账号或关窗会撤销连接，原卡片保留。重新连接时需再次授权。

## 验收

```sh
pnpm build:core
pnpm --filter @co-growth/web build
cargo test --locked -p co-growth-local --lib --features native
cargo build --locked -p co-growth-local --features native
node apps/web/tools/native-smoke.mjs
node apps/web/tools/cgraph-touch-smoke.mjs
node apps/web/tools/mac-commands-smoke.mjs
```

在 Mac 构建完成后运行 `bash apps/native/apple/smoke-macos.sh`。脚本从未签名 ZIP 解包，核对程序文件，用独立测试标识和临时本机签名验证冷启动、访达再次打开及重启。窗口测试程序单独编译，复用同一份 Rust 库，核对编辑、取消关闭、保存、重开、已保存内容和协作选择器注册。原生测试用临时目录检查请求、只读授权和关窗撤销。系统选择器的实际授权另在 Mac 上核对。测试不使用开发者证书，原 ZIP 保持不变。

证据位于 `target/native/apple/macos/smoke/`，仅收集 `report.json` 和样例窗口的 PNG。报告里的 `package` 与 `window` 分别记录交付程序副本和测试程序的结果。

浏览器验收需要 Playwright Chromium 和 WebKit，可在 `apps/web` 中运行 `pnpm exec playwright install chromium webkit`。也可用 `CG_CHROMIUM_BIN` 和 `CG_WEBKIT_BIN` 指定已安装的浏览器。测试只使用新建的独立资料库。

在装有 iOS Simulator 的 Mac 上，构建 simulator 后执行 `bash apps/native/apple/smoke.sh`。脚本只使用新建的临时 iPhone 模拟器。它核验匿名请求被拒绝，将仓库示例送入该模拟器的应用私有文件队列，检查 WebKit 解析后的文档摘要、缩略图和重开后的画布记录。对应目录保留 `initial.png`、`import.png` 与 `reopen.png`，随后清理本次创建的模拟器。系统文件提供方的授权另在设备上核对。

1. 断网进入访客库，新建卡片和画布。编辑多行正文时展开和收起键盘，确认当前输入可见，关闭应用后重开检查内容。
2. 打开仓库中的 `examples/mentoring.zh-CN.cgraph` 和 `.cgraphx`，未经编辑导出时文件摘要应一致。编辑、保存、重开并确认外部原件未改变。
3. 从文件管理器打开受支持的文件。核对应用显示副本、返回操作能退出文件视图，以及应用只请求所选文件的访问权。
4. 登录时在官网核对确认码。切回应用后检查授权状态和同步范围。取消登录、断网和恢复网络时都能继续使用访客库。
