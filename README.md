# Co-Growth 本地版

用卡片记录内容，用联图整理关系，在画布上安排它们。这个仓库提供本地版的 Rust 内核、WebAssembly 接口、画布、联图编辑器、工作台和本地模块源码。

## 在本机运行

准备 Rust 稳定版、C/C++ 编译环境、Node.js 24 和 pnpm 11。在仓库根目录运行以下命令。

~~~sh
pnpm install --frozen-lockfile
pnpm local
~~~

在本机浏览器打开终端显示的私人链接。该链接只在当前进程有效，请勿转发或截屏分享。服务只监听 `127.0.0.1:4328`。用 Ctrl+C 停止，之后运行 `pnpm start` 即可重新打开。修改前端源码后再运行 `pnpm local`。

1. 双击画布空白处或点“新卡片”，输入内容并保存。连线形成联图。点星标可收藏已入库的对象。
2. 点左上角打开画布列表，新建另一幅画布。在“对象库”选择卡片或联图，选择联动放入或独立放入。
3. 在详情中查看位置、复制引用、单独派生或预览重新联动。版本记录可另存副本。空间之间不共享对象，字号在各空间共用。

本机设备所有者是本地空间的管理者。SQLite 默认保存在 Windows 的 `%LOCALAPPDATA%\CoGrowthLocal`，其他系统使用 `$XDG_DATA_HOME/CoGrowthLocal` 或 `~/.local/share/CoGrowthLocal`。备份时先关闭服务并复制整个目录，恢复时可将 `CO_GROWTH_DATA` 指向备份的副本。端口可用 `CO_GROWTH_PORT` 更改。请保护设备账户和数据库目录，本地库没有额外的加密层。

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

- [对象规则](crates/information-core/src/lib.rs)和[画布排列](crates/canvas-layout/src/lib.rs)
- [本地服务](apps/local/src/main.rs)、[存储接口](apps/local/src/db.rs)、[分合传播](apps/local/src/projection.rs)和[本地工作台](apps/web/src/local/Workbench.tsx)
- [画布](apps/web/src/KnowledgeCanvas.tsx)、[工作台](apps/web/src/workbench-ui/index.tsx)和[功能模块](apps/web/src/features)
- [共享协议](packages/contracts/src)和[浏览器接口](packages/information-core/src/index.ts)

## 使用许可

源码公开，限非商业使用。允许按 [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) 使用、修改和分发。商业使用请另行取得授权。第三方组件沿用各自的许可证。详见 [LICENSE](LICENSE)。
