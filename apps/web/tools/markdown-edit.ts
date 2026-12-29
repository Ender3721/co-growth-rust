import assert from "node:assert/strict";
import {baseKeymap,chainCommands} from "prosemirror-commands";
import {history,redo,undo} from "prosemirror-history";
import {splitListItem} from "prosemirror-schema-list";
import {EditorState,TextSelection,type Transaction} from "prosemirror-state";
import {parseRichMarkdown,richMarkdownSchema,serializeRichMarkdown} from "../src/richMarkdown";

// Enter passes a Fragment from the transform package to the editor schema.
// Two model instances can render the document yet fail on this first split.
const enter=chainCommands(splitListItem(richMarkdownSchema.nodes.list_item),baseKeymap.Enter);
for(const source of ["**正文**","- **正文**","1. **正文**"]){
  const doc=parseRichMarkdown(source);
  let state=EditorState.create({doc,selection:TextSelection.atEnd(doc),plugins:[history()]});
  const apply=(tr:Transaction)=>{state=state.apply(tr);};
  assert(enter(state,apply));
  const split=state.doc;
  assert.equal((source.startsWith("*")?split:split.firstChild!).childCount,2);
  assert(undo(state,apply));
  assert(state.doc.eq(doc),"undo should restore the original marked text");
  assert(redo(state,apply));
  assert(state.doc.eq(split),"redo should restore the second paragraph or list item");
  apply(state.tr.insertText("下一行"));
  const saved=serializeRichMarkdown(state.doc);
  assert(saved.includes("**正文**")&&saved.includes("下一行"));
  assert.equal(parseRichMarkdown(saved).textContent,"正文下一行");
}
console.log("Markdown paragraphs, lists, Enter, undo and redo passed");
