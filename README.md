# Co-Growth 本地版

用卡片记录内容，用联图整理关系，在画布上安排它们。这个仓库提供本地版的 Rust 内核、WebAssembly 接口、画布、联图编辑器、工作台和本地模块源码。

## Windows 下载

[下载 Windows 10 / 11 x64 便携版 ZIP](https://github.com/Ender3721/co-growth-rust/releases/download/local-v0.2.1/Co-Growth-Local-0.2.1-windows-x64.zip) · [发布说明与校验值](https://github.com/Ender3721/co-growth-rust/releases/tag/local-v0.2.1)

全部解压后双击 `Co-Growth.exe`。工作台会在浏览器打开。保留程序窗口。重复双击程序或按回车，可重新打开工作台。保存后按 Ctrl+C 退出。升级前请先保存并关闭旧版。

首页使用与网页版一致的品牌、导航和空间切换。点「打开画布」继续编辑，左上角可返回工作台。查看模块关系可以从首页直接进入「构建空间」。预览版未签名，请核对发布页的 SHA-256。

- **暂不登录，直接使用**　继续打开原来的本机库。这里的内容不会因日后登录而自动上传。
- **登录并同步**　在网页上核对账号和确认码，勾选允许离线使用。账号的个人空间与本机库分开保存。只需要云端解词时，取消勾选「同步个人空间」。
- 使用「设置 → 基础设置」查看同步时间、冲突副本、离线有效期和退出入口。在网页的「本地版与设备」中可以撤销，设备下次连接服务时生效。退出与撤销都保留已保存的本机文件。

Windows 用当前系统用户的 DPAPI 保存设备登录信息，离线授权最长 30 天。其他系统的源码构建仅在当前进程里保存登录。个人空间同步自有画布、联图、卡片和关联的收藏。排除团队、加锁内容、其他本机空间、未来计划、接线和学习进度。不会自动传播删除。断网时先保存到本机，联网后按原版本提交。两端同时修改会保留本机冲突副本。

在两幅画布上联动放入同一张卡片，换电脑登录后仍会一起更新。选择独立放入的副本会保留来源，后续编辑互不影响。

## 网页和本机的区别

| 功能 | 网页工作台 | Windows 本地版 |
| --- | --- | --- |
| 首页 | 快速开始、成长活动、未来计划和最近摘要 | 快速开始、成长活动、本机计划和画布列表 |
| 个人内容 | 在线编辑 | 可离线编辑，登录后可选择同步 |
| 活动统计 | 个人空间活动 | 当前空间在本机保存的对象版本，含同步到本机的版本 |
| 好友与团队 | 在线协作 | 继续使用网页版 |
| 构建空间 | 服务端统一管理 | 主页或基础设置进入，所有本机空间共用 |

本机计划只写入当前空间，暂不与网页互传。已有模块配置首次升级时会复制一份。旧版可读取原配置，两版后续调整互相独立。

## 从源码运行

打包 Windows EXE 时需安装带资源编译器的 Windows SDK。准备 Rust 稳定版、C/C++ 编译环境、Node.js 24 和 pnpm 11。在仓库根目录运行以下命令。

~~~sh
pnpm install --frozen-lockfile
pnpm local
~~~

在本机浏览器打开终端显示的私人链接。该链接只在当前进程有效，请勿转发或截屏分享。服务只监听本机，默认端口 `4328`，占用时会另选可用端口。用 Ctrl+C 停止，之后运行 `pnpm start` 即可重新打开。修改前端源码后再运行 `pnpm local`。

1. 双击画布空白处或点“新建卡片”，输入内容并保存。连线形成联图。点星标可收藏已入库的对象。
2. 点左上角打开画布列表，新建另一幅画布。在“对象库”选择卡片或联图，选择联动放入或独立放入。
3. 在详情中查看位置、复制引用、单独派生或预览重新联动。版本记录可另存副本。每个空间有独立对象库。切换空间时，功能、界面和字号保持不变。

本机设备所有者是本地空间的管理者。SQLite 默认保存在 Windows 的 `%LOCALAPPDATA%\CoGrowthLocal`，其他系统使用 `$XDG_DATA_HOME/CoGrowthLocal` 或 `~/.local/share/CoGrowthLocal`。备份时先关闭服务并复制整个目录，恢复时可将 `CO_GROWTH_DATA` 指向备份的副本。端口可用 `CO_GROWTH_PORT` 更改。请保护设备账户和数据库目录，本地库没有额外的加密层。

## 使用与调整功能

- 点「任务引领」添加目标和任务。可以关联当前画布上的卡片，稍后回到同一位置。
- 点「更多 → 联图生成」粘贴文章、对话或打开本机文本文件。检查分段与连线，确认后一起入库。更换分切或连线方式后会保留原文，请重新预览。
- 点「更多 → 交互学习」回想、对照、记录结果。关闭自动加练后仍可以作答。

通过「设置 → 基础设置 → 进入构建空间」查看内核、基础模块和进阶模块。内核居中，基础和进阶模块向外排。把输出拖到输入，或右击连线选择兼容实现。选中线后按 Delete 或将输出端拉到空白处，可以预览断开。核对影响后确认才生效。固定引用可以查看来源。

接线、模块开关和布局在这台电脑的资料库之间共用。可以分别关闭收藏、对象复用、版本记录和联动编辑。联动编辑需要复用和版本记录，缺少其中一项时会暂停调整联动范围。已经联动的位置仍按原规则保存。再次开启后，原有内容和历史仍在。

本版首次打开旧库时，会在一次事务中升级到 SQLite 结构版本 4，将原有本机接线和上一次可撤销的设置复制到 `modules.sqlite3`。旧的分空间开关记录保留在原库，不再控制功能。请先备份，旧版程序无法直接打开升级后的库。

关闭实现会保留接线。卸载会清除相关接线，保留模块源码和已有数据。再次加入后可手动接线。即使关闭画布交互，也能通过基础设置中的列表恢复。同一张模块关系图里，点选模块可以查看接线、直接源码引用和固定依赖。拖动组合外框或四角，成员与端口会随之移动或缩放。构建空间不提供执行任意命令的入口。

## AI 解词

默认选择本机实现。运行一个支持 Ollama `/api/chat` 的离线服务，设置 `CO_GROWTH_MODEL` 为已安装的本机模型名，必要时设置 `CO_GROWTH_MODEL_PORT`（默认 11434），再启动工作台。客户端只请求 `127.0.0.1`，不跟随重定向。请使用自己信任的离线模型服务。失败时不会自动切换到云端。

在卡片中选词后点「划词解释」，也可以在「更多 → AI 解词」输入词句。默认只使用词句。可单独勾选并编辑上下文和提示。先查看草稿，再决定是否保存及是否连到原卡片。切换模型时保留已修改的草稿，显示原来的生成方式，不会自动重新发出请求。

需要云端处理时，在本地版登录，选择托管实现，核对本次外发的输入。云端默认使用 DeepSeek。未选择的上下文、整幅画布和本机库不会随解词请求发出。无需复制账号或模型密钥。登录、同步、云端解词可以分别停用，停用登录也会暂停依赖它的服务。

## 编译与检查

在 Windows x64 的 MSVC 环境中，完成上述安装后，用 Python 3.10+ 和 `pnpm portable` 生成内嵌工作台的压缩包和校验文件，输出到 `target/portable`。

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
- [设备授权](apps/local/src/account/mod.rs)、[同步](apps/local/src/sync/mod.rs)和[离线操作队列](apps/local/src/sync/queue.rs)
- [画布](apps/web/src/KnowledgeCanvas.tsx)、[工作台](apps/web/src/workbench-ui/index.tsx)和[功能模块](apps/web/src/features)
- [共享协议](packages/contracts/src)和[浏览器接口](packages/information-core/src/index.ts)
- [可装配模块](apps/local/capabilities.json)、[接线规则](crates/capability-runtime/src/lib.rs)、[构建空间](apps/web/src/local/Builder.tsx)和[引用扫描](apps/web/tools/local-references.mjs)

## 使用许可

源码公开，限非商业使用。允许按 [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) 使用、修改和分发。商业使用请另行取得授权。第三方组件沿用各自的许可证。详见 [LICENSE](LICENSE)。
