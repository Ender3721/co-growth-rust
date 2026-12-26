# Co-Growth 本地版

用卡片记录内容，用联图整理关系，在画布上安排它们。这个仓库提供本地版的 Rust 内核、WebAssembly 接口、画布、联图编辑器、工作台和本地模块源码。

## 在本机运行

准备 Rust 稳定版、C/C++ 编译环境、Node.js 24 和 pnpm 11。在仓库根目录运行以下命令。

~~~sh
pnpm install --frozen-lockfile
pnpm local
~~~

在本机浏览器打开终端显示的私人链接。该链接只在当前进程有效，请勿转发或截屏分享。服务只监听 `127.0.0.1:4328`。用 Ctrl+C 停止，之后运行 `pnpm start` 即可重新打开。修改前端源码后再运行 `pnpm local`。

1. 双击画布空白处或点“新建卡片”，输入内容并保存。连线形成联图。点星标可收藏已入库的对象。
2. 点左上角打开画布列表，新建另一幅画布。在“对象库”选择卡片或联图，选择联动放入或独立放入。
3. 在详情中查看位置、复制引用、单独派生或预览重新联动。版本记录可另存副本。空间之间不共享对象，字号在各空间共用。

本机设备所有者是本地空间的管理者。SQLite 默认保存在 Windows 的 `%LOCALAPPDATA%\CoGrowthLocal`，其他系统使用 `$XDG_DATA_HOME/CoGrowthLocal` 或 `~/.local/share/CoGrowthLocal`。备份时先关闭服务并复制整个目录，恢复时可将 `CO_GROWTH_DATA` 指向备份的副本。端口可用 `CO_GROWTH_PORT` 更改。请保护设备账户和数据库目录，本地库没有额外的加密层。

## 使用与调整功能

- 点「任务引领」添加目标和任务。可以关联当前画布上的卡片，稍后回到同一位置。
- 点「更多 → 联图生成」粘贴文章、对话或打开本机文本文件。检查分段与连线，确认后一起入库。更换分切或连线方式后会保留原文，请重新预览。
- 点「更多 → 交互学习」回想、对照、记录结果。关闭自动加练后仍可以作答。

通过「设置 → 基础设置 → 进入构建空间」查看当前接线。在「运行接线」中选择输入端旁的实现，或从输出端拖到输入端。核对会暂停的功能和影响到的空间，确认后生效。工作栏、设备级排版与接线在本机共用。标有空间名的开关只影响当前空间。

在当前空间可以分别关闭收藏、对象复用、版本记录和联动编辑。联动编辑需要复用和版本记录，缺少其中一项时会暂停调整联动范围。已经联动的位置仍按原规则保存。再次开启后，原有内容和历史仍在。

本版首次打开旧库时，会在一次事务中升级到 SQLite 结构版本 3，保留原有接线和上一次可撤销的设置。请先备份，旧版程序无法直接打开升级后的库。

关闭实现会保留接线。卸载会清除相关接线，保留模块源码和已有数据。再次加入后可手动接线。即使关闭画布交互，也能通过基础设置中的列表恢复。代码引用展示构建时从入口文件读取到的直接引用，虚线提示待核对的声明。构建空间不提供执行任意命令的入口。

## AI 解词

默认选择本机实现。运行一个支持 Ollama `/api/chat` 的离线服务，设置 `CO_GROWTH_MODEL` 为已安装的本机模型名，必要时设置 `CO_GROWTH_MODEL_PORT`（默认 11434），再启动工作台。客户端只请求 `127.0.0.1`，不跟随重定向。请使用自己信任的离线模型服务。失败时不会自动切换到云端。

在卡片中选词后点「划词解释」，也可以在「更多 → AI 解词」输入词句。默认只使用词句。可单独勾选并编辑上下文和提示。先查看草稿，再决定是否保存及是否连到原卡片。切换模型时保留已修改的草稿，显示原来的生成方式，不会自动重新发出请求。

托管实现需要 Co-Growth 云端开通相应接口，登录网页后从「设置 → 基础设置 → 本地版云端解词」创建专用凭据，在本机进程设置 `CO_GROWTH_CLOUD_TOKEN` 并重启。凭据限解词，替换、撤销或签发它的会话结束后失效。不要使用模型供应商密钥。切换时确认外发范围，每次请求再核对发送内容。云端默认通过 DeepSeek 解词。仅使用本地版无需云端凭据。

## 编译与检查

~~~sh
pnpm build
pnpm test
pnpm --filter @co-growth/web exec playwright install chromium
pnpm test:local
~~~

浏览器测试使用独立的临时数据目录。已有 Chromium 时也可以设置 `CHROMIUM_BIN` 指向可执行文件。

修改 Rust 后，运行 `rustup target add wasm32-unknown-unknown` 和 `pnpm wasm`，重新生成随源码分发的两个 WebAssembly 模块。

## 源码入口

要换用新的分切或连线算法，先看[接入模块和恢复接线](docs/modules.md)。

- [对象规则](crates/information-core/src/lib.rs)和[画布排列](crates/canvas-layout/src/lib.rs)
- [本地服务](apps/local/src/main.rs)、[存储接口](apps/local/src/db.rs)、[分合传播](crates/information-core/src/placement/projection.rs)和[本地工作台](apps/web/src/local/Workbench.tsx)
- [画布](apps/web/src/KnowledgeCanvas.tsx)、[工作台](apps/web/src/workbench-ui/index.tsx)和[功能模块](apps/web/src/features)
- [共享协议](packages/contracts/src)和[浏览器接口](packages/information-core/src/index.ts)
- [可装配模块](apps/local/capabilities.json)、[接线规则](crates/capability-runtime/src/lib.rs)、[构建空间](apps/web/src/local/Builder.tsx)和[引用扫描](apps/web/tools/local-references.mjs)

## 使用许可

源码公开，限非商业使用。允许按 [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) 使用、修改和分发。商业使用请另行取得授权。第三方组件沿用各自的许可证。详见 [LICENSE](LICENSE)。
