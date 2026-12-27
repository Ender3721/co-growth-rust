# CGraph 5 and CGraphX 1 file formats

[简体中文](CGraph.zh-CN.md) · [English sample](../examples/rain-garden.en.cgraph) · [Chinese sample](../examples/rain-garden.zh-CN.cgraph) · [Export to other tools](Graph-export.md#export-from-a-canvas)

A `.cgraph` file is a ZIP archive you can open and edit offline. It can hold several connected components and isolated cards. Opening a file requires no account and does not import it into a workspace.

## Edit a file across devices

- On the desktop, open **Copy or sync**. Copy creates a separate canvas. Set up sync links a new canvas to this file. Saving the file updates the linked canvas. After a workspace edit, choose **Update file from workspace** in the same panel. If both changed, save a separate workspace copy to keep both versions.
- Once your personal workspace has synced to an authorized device, edit offline and reconnect to sync. On the web, choose **Import graph file** in your personal workspace, edit the cloud canvas directly and download it from the canvas list. Use **Document attachments** in the editor to save an individual attachment.
- Both workspaces use the same thumbnail rules. Open older files again or refresh missing thumbnails. Opening a file alone never uploads it. Its path stays on the device.
- Copying, linking or importing an entire graph carries the layout, relationship descriptions, attachments, live graph settings and extensions. Re-exporting an unchanged graph preserves each archive entry's contents. ZIP compression and timestamps may differ. After edits, standalone comments move to the top of the graph text. Review all entries before uploading.

## Run a live graph

In the Windows app, open **Local files → New live graph example**, choose **Weekly review** and save it. In **Live** view, select **Run · Action list** above the meeting notes. The first structure filters four lines and removes duplicates to leave two tasks. Run **Feedback priorities** below it to rank three issues.

Data and feedback connections define each structure. A relationship used only for context keeps the structures independent. Each structure has a Run button above its input and a frame button to fit its cards in view. The local Rust engine reads just the selected structure's inputs. The canvas then plays the recorded steps. Opening a file or its settings never starts a run.

Click a line or its label to inspect its direction, description and delivered values. Use the menu to switch between connections linking the same two cards. Dashed orange lines carry feedback to the next round. Press Esc or click the background to close the panel. In **Study** view, click a line to cut it, drag across lines to cut several or click a label to edit its description.

Pause, step, scrub or adjust playback speed on the bottom bar. Pausing stops playback only. Choose the node name to frame the current step. **Details** shows the full messages and lets you copy results. Long lists on connections show just the first few items.

While the bar is open, edits to the active structure's inputs trigger a fresh run after you stop typing. Once playback finishes or you open **Details**, switching structures leaves the previous outputs visible for comparison. Editing those earlier inputs clears their old results without rerunning the active structure. Ctrl+S saves changes to the word picker. The **Feedback** switch only affects the current session. Close the bar with × to stop automatic updates. The document stores no run history.

- [Weekly review](../examples/weekly-review.en.cgraphx) has two independent structures. Change the filter to `[Done]` or replace the issue tags. Inspect **Review together** to see why the lists are related.
- [Combine registrations](../examples/roster.en.cgraphx) merges two lists and produces a check-in list and seat count. Enter one registration per line. Identical lines count once. Use unique registration IDs if two people share a name.
- [Topics from tags](../examples/topic-flow.en.cgraphx) sends names and counts from A to B on separate connections. B sends the selected word back so A skips it next round. Switch B to **Least frequent**. Ties follow first appearance. Separate words with spaces or punctuation.
- [Simulate a review workflow](../examples/signal-flow.en.cgraphx) sends a draft message down two paths. Both replies must arrive before the next step can fire. Set the return connection from **Check sources** to **Relationship only** and inspect the missing condition. This example only processes text.

Use the settings button beside the view switch to open **Nodes and connections**. If you have several structures, select one at the bottom of the panel. Regular cards and relationships stay idle. Use **Apply and run** to try a change, Ctrl+S to save the document and **Copy results** to take the output elsewhere. To count distinct names, connect three cards with two **Data** arrows. Choose **Input text**, **Remove duplicates** and **Count items** in order. Enter one name per line in the first card.

| Operation | Behavior |
| --- | --- |
| Input text, Split words, Filter by keyword | Read nonempty lines, split on whitespace and common punctuation, or keep lines containing a keyword from the filter card |
| Remove duplicates, Sort text, Count items, Collect results | Keep the first occurrence, sort by Unicode order, count entries or append new results each round |
| Word frequency, Most frequent, Least frequent | Count incoming words or the card's own text if there is no data connection. Select using separate name and count connections from the same frequency node |
| New messages | Start with data or the card text. Forward each distinct message once. Feedback delivers new messages in the following round |
| Conditional signal | Enter one required message per line. After exact matches arrive across one or more rounds, emit the card title once |

The runner reads text and line breaks, ignoring formatting such as bold. A keyword such as `[done]` keeps its literal brackets. Links contribute their labels and images their alternative text. Saving preserves the original formatting.

If you add collectors, the final results include only their outputs. Otherwise, the last nodes provide the results. Inspect intermediate values by round. **Not triggered** lists missing messages.

### Run settings in the file

An optional `CoGrowth.Flow` header in `graph.txt` binds operations and connections by ID. This example routes text from A to B over e1. Actual endpoints and direction come from the current canvas. Parallel connections remain distinct. Editing a description does not change an operation.

```text
CoGrowth.Flow = {"version":1,"nodes":[{"id":"A","op":"input"},{"id":"B","op":"unique"}],"edges":[{"id":"e1","port":"data"}]}
```

The local runner uses built-in Rust operations on the required text only. It never loads executable code from a document. Limits are 64 nodes, 256 connections, 64 KB of total input and 32 rounds. Ordinary data connections must be acyclic. A value over 4,096 items or an excessive trace stops execution. Results are marked partial if rounds run out. Disable **Live graph** to keep editing documents without the runner.

Saving as `.cgraph` keeps the plan dormant. Convert back to `.cgraphx` to run it. Placing a copy in an existing canvas transfers only canvas content. Whole-file imports and sync preserve the plan without running it. Run history stays out of the file. Unrecognized plans are preserved when editing the document.

## Multiple relationships between the same two cards

Open the [mentoring example](../examples/mentoring.zh-CN.cgraphx) or choose **New .cgraphx** in Local files. Drag from A to B twice and from B to A once. Click a label to edit one relationship. Each has its own name, multiline description and ID. Choose **Canvas structure → Copy relationship descriptions** for a readable text excerpt.

Choose **Save as** to change the format or syntax. The new document gets its own document ID and keeps the internal IDs. The original remains unchanged. Ctrl+S and Ctrl+Shift+S keep the current format and syntax. For clients 0.3.7 and 0.3.8 choose [.cgraph with Chinese syntax](../examples/mentoring.zh-CN.cgraph). They display labels and retain separate descriptions. Renaming the extension alone does not convert a document.

### CGraphX 1 syntax

Use the same ZIP entries, IDs, nodes, groups, layout, attachments and validation rules described below. The first line is `Co-Growth CGraphX/1-draft.2` for English or `Co-Growth CGraphX/1-draft.1` for Chinese. In the relations section each record starts with `& edgeID | source → target | "kind"`. Use `--` for an undirected edge. Swap the endpoints and use a separate ID for a return edge. The kind is a nonempty JSON string without whitespace. Use `Label` for a display name with spaces. Put descriptions, attachments, ports and custom properties directly under their relationship. Only nodes and groups appear in the details section.

```text
Co-Growth CGraphX/1-draft.2
Document = "pair-demo"
Title = "Mentoring"

[Relations]
& r1 | A → B | "guides"
  Description = "Review the experiments each week."
& r2 | A → B | "funds"
  Description = "Cover the cost of materials."
& r3 | B → A | "reports"
  Description = "Send results and questions to the mentor."

[Details]
@ A | "Mentor"
@ B | "Student"
```

Conversion to CGraph 5 writes one line per relationship and moves its properties under the matching `& edgeID` in the details section. Undirected links start at their original source to preserve port assignments. Conversion back to CGraphX joins each record by ID. Both formats keep layout and media in the archive.

## CGraph 5 in either syntax

The rain garden examples have the same document ID, text, layout and attachment. Follow the pipes from the roof into the garden and on to the pond. The nearby gauge has an undirected link. The outline groups the garden and gauge. It adds no edges.

| File syntax | First line of `graph.txt` | Read without opening the ZIP |
| --- | --- | --- |
| English | `Co-Growth CGraph/5-draft.2` | [English graph.txt](../examples/en/graph.txt) |
| Chinese | `Co-Growth CGraph/5-draft.1` | [Chinese graph.txt](../examples/zh-CN/graph.txt) |

The first line selects the syntax. Changing the interface language leaves existing files alone. Both versions support multilingual values.

- **New files and canvas exports** follow the interface language by default. You can choose a fixed syntax in language settings.
- **Save** and the ordinary **Save As** keep the file's syntax. Save As assigns a new document ID.
- **For Windows 0.3.7 and 0.3.8**, open language settings in the document toolbar, select Chinese for the copy and choose Save As in that dialog. This produces a draft.1 file. Conversion changes the reserved words and version line together. Changing only the first line cannot convert a document.

## Make a small file

Save this complete example as UTF-8 `graph.txt`. Put it at the root of a ZIP archive and give the archive a `.cgraph` extension. The editor supplies a layout when one is missing.

```text
Co-Growth CGraph/5-draft.2
Document = "garden-demo"
Title = "Where the water goes"

[Relations]
@ garden
  ← feeds e1 roof
  → overflow e2 pond

[Details]
@ roof | "Roof"
@ garden | "Rain garden"
  Content = "The basin fills after rain."
@ pond | "Pond"
& e2
  Label = "Overflow"
+ site | "Downstream"
  Members = ["@garden","@pond"]
```

### Parsing rules

1. Read LF or CRLF lines. A leading UTF-8 BOM is allowed. Skip blank lines and lines beginning with `#` after trimming. A property is `key = JSON-value` on one line. Use JSON escapes such as `\n` inside strings. Keys must be unique in their block and JSON object. The reader rejects `__proto__`, nesting beyond 40 levels, non-finite numbers and integers outside JavaScript's safe integer range.
2. The header requires a nonblank document ID string and a title string. Omit `RequiredFeatures` or supply `[]`. Optional counts must match the graph. Supply both sections exactly once, in either order.
3. In `[Relations]`, `@ nodeID` selects the current node. Each following row gives a direction, a single-token kind, an edge ID and the other node ID. `→` leaves the current node, `←` enters it and `--` is undirected. Text after `|` in this section is a display hint. Define each edge once. Parallel edges have different IDs. A loop is one edge and contributes twice to the degree.
4. In `[Details]`, declare **every** node as `@ id | "Title"`, including isolated nodes. Use `& edgeID` for optional properties of an existing edge and `+ id | "Title"` for a group. A group must resolve to at least one node. `Members` accepts `@nodeID` and `+groupID` strings. Nested groups may share members. Missing members and cycles are errors.
5. Use case-sensitive IDs unique within each of the node, edge and group collections. IDs contain 1–64 Unicode code points. Exclude whitespace, ASCII controls U+0000–001F and `| @ & + =`. The names `__proto__`, `constructor` and `prototype` are reserved. Titles may repeat. Every edge endpoint must name a node.

The writer visits nodes by descending degree, then creation time and ID, and emits each previously unseen edge by ID. It rewrites relation hints and counts. Comments, whitespace and declaration order may change when saving.

## Reserved words

| Scope | English | Chinese |
| --- | --- | --- |
| Sections | `[Relations]`, `[Details]` | `[关系]`, `[细节]` |
| Header | `Document`, `Title`, `Source` | `文档`, `图名`, `来源` |
| Header | `Nodes`, `Relations`, `Groups` | `节点`, `关系`, `包络` |
| Header | `Encoding`, `RequiredFeatures`, `Attachment.<id>` | `编码`, `必需特性`, `附件.<id>` |
| Header and details | `Created`, `Modified` | `创建时间`, `修改时间` |
| Details | `Content`, `Behavior`, `Description` | `正文`, `行为`, `说明` |
| Details | `Attachments`, `Members`, `Label` | `附件`, `成员`, `标签` |
| Details | `CanvasCard`, `CanvasEdge` | `画布卡片`, `画布连线` |
| Details | `Ports`, `SourcePort`, `TargetPort` | `端口`, `源端口`, `目标端口` |
| Details | `Interface`, `API`, `Role`, `Capability` | `界面`, `接口`, `角色`, `能力` |
| Card media | `CanvasCard.media[].attachment` | `画布卡片.media[].附件` |

The canvas uses the first string among `Content`, `Behavior` and `Description` for the body. An edge's `Label` overrides the displayed kind. The media reference above is the only translated key inside JSON. Values, IDs, relationship kinds, other nested keys and layout keys stay unchanged.

Reserved words are scoped. An English document rejects the corresponding Chinese reserved key in the same scope. A Chinese document may have an extension called `Content`. Converting it to English stops to protect that field. Rename the extension or keep the original syntax.

## Layout and attachments

- Optional `layout.json` uses `"version": 1` in both syntaxes. A node entry such as `{"pos":[-155,55],"size":[310,170]}` lives under `nodes` keyed by node ID. Positions are top-left corners relative to the center of the cards' bounding box on save. X increases to the right and Y downwards. Sizes are width and height. Missing geometry gets defaults. A group's outline follows its members. The sample uses `groups.site` for style.
- A header entry `Attachment.m1` indexes one file by its `path` under `media/`, byte count `bytes` and hexadecimal `sha256`. The sample also supplies `name`, `mime`, `description` and `refs`. Nodes and edges refer to `m1` through `Attachments = ["m1"]`. A card media item uses `"attachment":"m1"` to display the file on the card.
- Open the example ZIP and find `media/flow.txt` once. Both `@garden` and `&e2` reference it. Saving rebuilds reverse references and reuses embedded files by SHA-256. Card text is written per node. Export omits workspace card identities. Review the whole archive before sharing, including unreferenced files that may remain after an edit.

## Implementation notes

| Reader limit | Value |
| --- | --- |
| Archive and each uncompressed entry | 32 MiB each |
| Total uncompressed size | 64 MiB |
| Entries | 1,024 |
| Encoded entry name | 512 bytes |
| Nodes plus groups | 50,000 |
| Edges | 75,000 |

Use stored or Deflate entries with relative UTF-8 paths and forward slashes. The in-memory [ZIP reader](../apps/web/src/local/cgraph/archive.ts) checks lengths and CRCs, rejects encryption, symlinks and unsafe paths, and detects duplicate names after NFC normalization and lowercasing. The [desktop writer](../apps/local/src/cgraph.rs) verifies a temporary file in the destination directory and checks the original revision before replacement. If the original changed, save a separate copy.

The [syntax table](../apps/web/src/local/cgraph/syntax.ts) maps both versions to the same in-memory keys. [Text parsing and writing](../apps/web/src/local/cgraph/format.ts) operate on `graph.txt`. The [document adapter](../apps/web/src/local/cgraph/document.ts) validates the full archive and projects it onto the canvas. To convert a copy in application code, pass the document bytes as a `Uint8Array`.

```ts
import { readDocument, encodeDocument, insertion } from "./document";

const doc = await readDocument(bytes);
const draft = insertion(doc, false);
const copy = await encodeDocument(doc, draft, true, "zh");
```

Here `false` skips adding document attachments to cards in the draft. The writer still carries the original archive entries. The third argument `true` requests a new document ID. Use `"en"` for an English copy. After installing workspace dependencies, run the format checks from the repository root.

```sh
pnpm --dir apps/web exec node --import tsx tools/cgraph-smoke.ts
pnpm --dir apps/web exec node --import tsx tools/cgraph-languages.ts
```
