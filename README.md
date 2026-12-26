# Co-Growth 本地版

用卡片记录内容，用联图整理关系，在画布上安排它们。这个仓库提供本地版的 Rust 内核、WebAssembly 接口、画布、联图编辑器、工作台和本地模块源码。

## 编译与检查

使用 Rust 稳定版、Node.js 24 和 pnpm 11。在仓库根目录运行以下命令。

~~~sh
pnpm install
pnpm typecheck
pnpm test
~~~

修改 Rust 后，运行 `rustup target add wasm32-unknown-unknown` 和 `pnpm wasm`，重新生成随源码分发的两个 WebAssembly 模块。

## 源码入口

- [对象规则](crates/information-core/src/lib.rs)和[画布排列](crates/canvas-layout/src/lib.rs)
- [画布](apps/web/src/KnowledgeCanvas.tsx)、[工作台](apps/web/src/workbench-ui/index.tsx)和[功能模块](apps/web/src/features)
- [共享协议](packages/contracts/src)和[浏览器接口](packages/information-core/src/index.ts)

## 使用许可

源码公开，限非商业使用。允许按 [PolyForm Noncommercial 1.0.0](https://polyformproject.org/licenses/noncommercial/1.0.0) 使用、修改和分发。商业使用请另行取得授权。第三方组件沿用各自的许可证。详见 [LICENSE](LICENSE)。
