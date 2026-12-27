# 接入模块和恢复接线

把一个功能拆到可以单独验收的动作，再选择实现。比如「联图生成」可以从画布上关闭。使用它时，材料输入、分切和组织连线都必不可少。文件读取可以单独关闭，粘贴文字仍可生成联图。

## 图文档

「图文档」模块（file.cgraph）通过 cgraphCanvas 使用画布编辑。系统打开和保存对话框由 apps/local/src/cgraph.rs 管理，页面只能用本次会话的文件标识读写。apps/web/src/local/cgraph 负责校验、画布转换、附件和保存确认。关闭模块会移除图文档入口，已保存的文件保持原状。用 pnpm test 检查格式和写入冲突，用 Windows 本地版验收置入与撤销。

## 图导出

[图导出](Graph-export.md)（graph.export）通过 exportCanvas 接收画布快照。转换只在本机进行。停用后保留 Co-Growth JSON 和原导入入口，图文档的打开和保存仍由 file.cgraph 负责。运行 pnpm test 验证五种格式，构建后运行 node apps/web/tools/graph-export-browser.mjs 验收中英文文档的实际下载。

## 活图运行

「活图运行」（graph.run）通过 runDocument 接收图文档草稿。关闭它仍能编辑文件。停用图文档或断开读取草稿的连线会暂停运行。启用之后，需要手动点「运行」。

运行期间，[草稿观察](../apps/web/src/local/cgraph/useFlowRun.ts)只比较计算涉及的字段。移动卡片不重算。每次输入变更都撤销上次请求的显示资格。[播放顺序](../apps/web/src/local/cgraph/timeline.ts)由 Rust 记录决定，反馈在本轮普通传递完成后显示。[画布](../apps/web/src/local/cgraph/FlowCanvas.tsx)使用只读卡片和路径接口，播放、定位和临时关闭反馈均不改文件。

[字段和样例](CGraph.zh-CN.md#运行一张活图) · [消息定义](../packages/contracts/src/graph/flow.ts) · [本机入口](../apps/local/src/cgraph.rs) · [Rust 执行器](../crates/information-core/src/flow.rs) · [逐轮验收](../apps/web/tools/cgraph-live-smoke.mjs)

新增操作时同时更新操作枚举、接线校验、求值和中英文名称。把状态留在一次运行里。用 pnpm test 验证重复消息、不同轮次的条件和格式转换。用便携版运行 apps/web/tools/cgraphx-smoke.mjs 验证打开、改线、运行、保存和重开。

## 试一次更换

1. 在「更多功能 → 联图生成」输入三段文字，段落之间空一行。点「预览结果」。默认依次连接，第三张卡片接第二张。
2. 点「更换方式」，在模块关系图里把关系组织换为「首段发散」。确认影响范围，应用后返回。
3. 原文仍在。重新预览，第三张卡片现在接第一张。只有点「确认放入画布」才会保存。再次换用算法不会改写已保存的联图。
4. 需要分支时，在预览中点第三张的「编辑」，将上级改为第二张。取消第二张，第三张会按当前方式连回第一张。重新勾选第二张可恢复此前的上级。

## 添加分切实现

| 位置 | 要做的事 |
| --- | --- |
| [分切函数](../apps/web/src/local/segment.ts) | 参照 `segment` 编写新函数，接收原文，返回带标题和正文的 `Piece[]`。不要在分切时写入数据库。 |
| [模块清单](../apps/local/capabilities.json) | 参考 `text.paragraph` 新增带唯一 ID 的模块。指向真实源码入口，声明 `Segment` 版本 1，输入 `SourceText`，输出 `Fragments`。 |
| [生成入口](../apps/web/src/local/Generate.tsx) | 导入新函数，用同一个 ID 登记到 `methods.split`，写明使用提示。接入连线算法时改用 `methods.organize`。 |
| [草稿预览](../apps/web/src/local/generation.ts) | 用同一份输入测试新旧实现和无效输入。生成结果经预览检查，再交给[画布放置](../apps/web/src/local/draft.ts)和[本地事务](../apps/local/src/service.rs)。 |

在仓库根目录执行 `pnpm build`，重新读取源码引用并编译。用 `pnpm test` 验证规则，再用 `pnpm test:local` 在临时库里验证浏览器操作。首次运行前按[启动说明](../README.md)安装依赖和浏览器。新增实现需要重新编译，已编译的实现可以在构建空间里切换。

## 查找缺少的能力

- 选中模块可查看它直接引用的入口。固定引用只读。[扫描脚本](../apps/web/tools/local-references.mjs)识别登记入口间的直接导入。动态调用、间接依赖和未登记的文件需要结合源码检查。
- 在同一张图上，可调接线从提供方指向输入端。[Rust 运行时](../crates/capability-runtime/src/lib.rs)校验版本、输入输出、数量和必需依赖。[本机配置](../apps/local/src/runtime.rs)在 `modules.sqlite3` 统一保存本机接线和启停状态，应用前再次核对预览和版本。
- [画布](../apps/web/src/features/canvas-surface)内置单选、多选和框选，提供端口定位、拖动和包络。包络与画布的「沿卡片外缘」共用轮廓算法，实时按组内卡片的位置重算。双击上沿的名称改名，拖动轮廓移动整组，拖动角点缩放成员。[接线操作](../apps/web/src/features/module-map/wiring.ts)提供可调模块的操作清单。拖动、菜单和快捷键调用同一个预览与确认入口。
- 画布无法使用时，从「设置 → 基础设置 → 进入构建空间」的列表中选择缺少能力的模块，接入可用实现。刚改错时可用「恢复上次接线」。无需删除个人库。
- 本机不同账号和空间使用同一套模块。切换空间只切换可访问的内容。关闭收藏等扩展会保留记录。[装卸测试](../apps/local/src/extension_tests.rs)按清单逐个断开和恢复，检查受影响的操作和基本读写。
