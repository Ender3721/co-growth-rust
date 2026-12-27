# 从画布导出到其他工具

打开画布或 Windows 图文档，点顶部的「导出/导入画布」。选择格式，检查结构和「文件内容」，再点「下载文件」。Windows 工作台还可通过「文件 → 导出为其他格式」打开同一面板。想保留逐条关系说明和附件，点「另存为」选择 .cgraphx 或 .cgraph。只需要文字时，点「画布结构 → 复制关系描述」。

- 只想分享其中一部分，先选中卡片，打开面板后点「仅选中」。只输出选中节点之间的连线。画布名、节点标题和关系标签会保留，分享前也请检查文件名。
- 关闭「包含正文」可以去掉卡片笔记，写在笔记中的网址也会一起去掉。五种外部格式都省略附件字段、评论、编辑历史、账户信息和内部对象 ID。
- 导出取打开面板时的画布内容，包含刚编辑的文字。转换在本机完成。既有的保存、自动保存、同步设置不变。预览用于查看结构，最终排版取决于目标工具。

| 用途 | 文件 | 可以带走的内容 |
| --- | --- | --- |
| 在 Obsidian 接着整理 | [JSON Canvas](https://jsoncanvas.org/spec/1.0/) `.canvas` | 文字卡、整数坐标和尺寸、矩形分组、关系标签与箭头。标题和正文合为一段 Markdown。 |
| 分析网络 | [GraphML](https://graphml.graphdrawing.org/specification/element_edge.xsd.htm) `.graphml` | 类型、标题、可选正文、坐标、尺寸、连线标签和方向。装饰框不参与分析。 |
| 自动排版 | [DOT](https://graphviz.org/doc/info/lang.html) `.dot` | Graphviz 按结构重新排版。正文作为提示文字。混合图用无箭头线表示无向关系。 |
| 编辑流程图 | [Draw.io](https://www.drawio.com/docs/reference/file-format/) `.drawio` | 文字、独立边框和可编辑连线。自环和重复连线有转折点。下方有空位的独立笔记可自动增高，其余长文可拉大卡片查看。 |
| 制作表格 | [CSV](https://www.rfc-editor.org/rfc/rfc4180) `.csv` | 合并表含分组和成员编号。也可分别下载 `.nodes.csv` 和 `.edges.csv`，用同一范围内的编号关联。 |

**几个容易混淆的地方**

- GraphML 默认逐条保留方向。图中既有单向又有无向关系时，可选 NetworkX 兼容模式，统一用有向边并在 `originalDirected` 中标记原方向。读回 Co-Growth 会恢复原方向。无向边参与算法前应先按该字段处理。
- 新文件每次按当时的顺序分配 `n1`、`g1`、`e1` 等编号。同名节点各自保留。CSV 采用 UTF-8 BOM，可能被电子表格识别成公式的文本会[加前导制表符](https://owasp.org/www-community/attacks/CSV_Injection)。源数据保持原样。
- 图形和自由笔迹只带出目标格式能表达的文字、类型或外框。包络和分组可以变为矩形或成员列表，嵌套层级、手绘线条和特殊样式无法完整还原。
- 「导入画布」继续接受 Co-Growth JSON 和 GraphML，已有 GraphML 中的应用字段也能读取。导入上限是 20 MB，超出会提示，仍可下载。只有导出完整画布和正文时才能选 Co-Growth JSON，它可能包含附件数据、评论和内部标识。

## Export from a canvas

Open **Export/import canvas**, choose the format, check **File contents**, and download. Choose **Selected** to keep only those nodes and the edges between them. Clear **Include body text** to omit notes. Names and relationship labels remain visible. The preview shows structure. Layout can change in the destination app.

Use JSON Canvas for Obsidian, GraphML for analysis, DOT for Graphviz, Draw.io for editable diagrams, or CSV for tables. For mixed graphs, NetworkX mode stores each original direction in `originalDirected`. CSV exports can be split into node and edge tables. Keep the same selection and graph order for both. Only Co-Growth JSON and GraphML can be imported here. Keep a `.cgraphx` or `.cgraph` copy for the full document, including relationship descriptions and attachments. For plain text, choose **Canvas structure → Copy relationship descriptions**.
