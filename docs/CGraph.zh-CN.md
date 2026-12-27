# CGraph 5 图文档格式

[English](CGraph.md) · [英文语法样例](../examples/rain-garden.en.cgraph) · [中文语法样例](../examples/rain-garden.zh-CN.cgraph) · [导出到其他工具](Graph-export.md)

`.cgraph` 是可以离线打开、编辑的 ZIP 文件。一份文档能放多张联图和独立卡片。打开文件无需账号，也不会自动导入空间。选择**复制**会新建一幅独立画布。选择**同步**后，保存文件时会单向更新关联画布。目标画布若已被改动，同步会暂停。

## 用两种语法读同一张图

两份雨水花园样例共用文档 ID，正文、布局和附件也相同。顺着箭头读，雨水从屋顶流进花园，蓄满后流向池塘。花园和雨量计的无向连线表示两者相邻。包络圈出观察点，不增加连线。

| 文件语法 | `graph.txt` 首行 | 直接阅读 |
| --- | --- | --- |
| 英文 | `Co-Growth CGraph/5-draft.2` | [英文 graph.txt](../examples/en/graph.txt) |
| 中文 | `Co-Growth CGraph/5-draft.1` | [中文 graph.txt](../examples/zh-CN/graph.txt) |

首行决定文件语法。切换界面语言不会改变已有文件。两种语法中的正文均可使用多种语言。

- **新建文档和导出画布**默认跟随界面语言。也可以在「语言设置」中固定新建和导出的文件语法。
- **保存**和普通的**另存为**都沿用原语法。另存为会分配新的文档 ID。
- **给 Windows 0.3.7 和 0.3.8 使用**时，在文档工具栏打开「语言设置」，将「副本语法」选为「中文（兼容 0.3.7 和 0.3.8）」，再点面板内的「另存为…」。这样会得到一份 draft.1 文件。转换时需一起更改版本行和保留字，只改首行无法完成转换。

## 手写第一份文档

把下面的完整示例以 UTF-8 保存为 `graph.txt`，放到 ZIP 压缩包的根目录，再把压缩包扩展名改成 `.cgraph`。未提供布局时，编辑器会自动排列节点。

```text
Co-Growth CGraph/5-draft.1
文档 = "garden-demo"
图名 = "雨水去了哪里"

[关系]
@ garden
  ← 流入 e1 roof
  → 溢出 e2 pond

[细节]
@ roof | "屋顶"
@ garden | "雨水花园"
  正文 = "下雨后，洼地开始蓄水。"
@ pond | "池塘"
& e2
  标签 = "溢流"
+ site | "下游"
  成员 = ["@garden","@pond"]
```

### 读写规则

1. 支持 LF、CRLF 换行和文件开头的 UTF-8 BOM。去除首尾空白后，忽略空行和以 `#` 开头的行。属性按 `键 = JSON值` 独占一行。字符串换行用 `\n`。同一属性块、同一 JSON 对象内的键不能重复。禁止 `__proto__`、超过 40 层的嵌套、非有限数和超出 JavaScript 安全整数范围的整数。
2. 文件头必须有非空白的文档 ID 字符串和图名字符串。`必需特性` 可省略或写 `[]`。节点、关系、包络数可省略，写出时必须准确。关系段和细节段各出现一次，顺序不限。
3. `[关系]` 中的 `@ 节点ID` 指定当前节点。其后的每行依次写方向、无空格的类型、边 ID、另一端节点 ID。`→` 从当前节点出发，`←` 指向当前节点，`--` 表示无向。此段 `|` 之后的文字只帮助阅读。每条边只写一次。同一对节点可用不同 ID 表示多条边。自环是一条边，计算连接数时计两次。
4. `[细节]` 中用 `@ ID | "标题"` 声明**全部节点**，包括孤点。用 `& 边ID` 给已有边补充属性，用 `+ ID | "标题"` 声明包络。`成员` 数组中的 `@节点ID` 指节点，`+包络ID` 指另一包络。允许嵌套和共享成员，展开后至少要有一个节点。缺少成员或循环包含会报错。
5. 节点、边、包络的 ID 分别唯一，区分大小写。每个 ID 长 1 至 64 个 Unicode 码点，不含空白、U+0000–001F 控制符及 `| @ & + =`。`__proto__`、`constructor`、`prototype` 不能用作 ID。标题允许重复。连线的两端都必须是已有节点。

保存时按连接数从多到少排列关系段，同数按创建时间和 ID 排序。每组按边 ID 写出尚未记录的边。程序会重建关系段的显示提示和计数，注释、空白和声明顺序可能改变。

## 保留字对照

| 位置 | 英文 | 中文 |
| --- | --- | --- |
| 分段 | `[Relations]`、`[Details]` | `[关系]`、`[细节]` |
| 文件头 | `Document`、`Title`、`Source` | `文档`、`图名`、`来源` |
| 文件头 | `Nodes`、`Relations`、`Groups` | `节点`、`关系`、`包络` |
| 文件头 | `Encoding`、`RequiredFeatures`、`Attachment.<id>` | `编码`、`必需特性`、`附件.<id>` |
| 文件头和细节 | `Created`、`Modified` | `创建时间`、`修改时间` |
| 细节 | `Content`、`Behavior`、`Description` | `正文`、`行为`、`说明` |
| 细节 | `Attachments`、`Members`、`Label` | `附件`、`成员`、`标签` |
| 细节 | `CanvasCard`、`CanvasEdge` | `画布卡片`、`画布连线` |
| 细节 | `Ports`、`SourcePort`、`TargetPort` | `端口`、`源端口`、`目标端口` |
| 细节 | `Interface`、`API`、`Role`、`Capability` | `界面`、`接口`、`角色`、`能力` |
| 卡片媒体 | `CanvasCard.media[].attachment` | `画布卡片.media[].附件` |

画布依次查找 `正文`、`行为`、`说明`，取第一个字符串作为卡片正文。连线如有 `标签`，优先显示标签。嵌套 JSON 只有表中最后一项的附件键会随语法转换。用户文字、ID、关系类型、其他嵌套键和布局键均保留原值。

保留字按位置区分。英文语法拒绝同一位置对应的中文保留字。中文文件的细节里可以有名为 `Content` 的扩展字段。另存为英文语法时，该名称会与英文保留字冲突，程序会停止转换。可以改扩展字段名，或保留原语法。

## 布局与附件

- `layout.json` 可选，两种语法均用 `"version": 1`。节点按 ID 放在 `nodes` 下，如 `{"pos":[-155,55],"size":[310,170]}`。保存时以全部卡片的外接矩形中心为原点，记录每张卡片左上角的位置。向右、向下为正，尺寸依次是宽和高。缺失的位置或尺寸由程序补齐。包络外框跟随成员，样例在 `groups.site` 中记录外框样式。
- 文件头的 `附件.m1` 用 `path` 指向 `media/` 下的原件，记录字节数 `bytes` 和十六进制校验值 `sha256`。样例还记录了 `name`、`mime`、`description` 和 `refs`。卡片和边用 `附件 = ["m1"]` 引用原件。要在卡片上显示文件，在媒体条目中写 `"附件":"m1"`。
- 查看样例的 ZIP 内容。`@garden` 和 `&e2` 共用一份 `media/flow.txt`。保存时程序重建反向引用，按 SHA-256 复用已嵌入的附件。正文按节点写入，导出时不携带空间中的卡片身份。删除引用后，原件仍可能留在包里。分享前请检查整个压缩包。

## 开发说明

| 读取限制 | 上限 |
| --- | --- |
| 整个压缩包、单项解压后大小 | 各 32 MiB |
| 全部条目解压后总大小 | 64 MiB |
| 条目数 | 1,024 |
| 编码后的条目名称 | 512 字节 |
| 节点与包络总数 | 50,000 |
| 边数 | 75,000 |

使用无压缩或 Deflate 压缩，路径用 UTF-8 相对路径和正斜杠。[ZIP 读取器](../apps/web/src/local/cgraph/archive.ts) 在内存中检查长度、CRC、路径以及按 NFC 规范化并转小写后的重名，拒绝加密和符号链接。[桌面文件写入](../apps/local/src/cgraph.rs) 会在目标目录写入临时文件并校验。替换前再次检查原件版本，检测到外部改动时请另存副本。

[语法表](../apps/web/src/local/cgraph/syntax.ts) 将两种语法映射为相同的内存字段。[文本读写](../apps/web/src/local/cgraph/format.ts) 处理 `graph.txt`。[文档转换](../apps/web/src/local/cgraph/document.ts) 校验整个压缩包并生成画布数据。在程序中另存英文语法的副本时，将原始文件的 `Uint8Array` 字节传给读取函数。

```ts
import { readDocument, encodeDocument, insertion } from "./document";

const doc = await readDocument(bytes);
const draft = insertion(doc, false);
const copy = await encodeDocument(doc, draft, true, "en");
```

这里的 `false` 表示无需把文档附件额外放进卡片，原始文件条目随文档保留。第三个参数 `true` 会生成新的文档 ID。若要另存中文语法，传 `"zh"`。安装工作区依赖后，在仓库根目录运行格式测试。

```sh
pnpm --dir apps/web exec node --import tsx tools/cgraph-smoke.ts
pnpm --dir apps/web exec node --import tsx tools/cgraph-languages.ts
```
