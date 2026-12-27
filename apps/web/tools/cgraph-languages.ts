import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {getUiLanguage, setUiLanguage} from "../src/i18n";
import {text,unpack} from "../src/local/cgraph/archive";
import {emptyDocument,readDocument,encodeDocument,insertion} from "../src/local/cgraph/document";
import {EN_VERSION, VERSION, graphText, parseGraph, type Syntax} from "../src/local/cgraph/format";

const sample=(name:string)=>readFile(new URL("../../../examples/"+name,import.meta.url));
const raw=(data:Uint8Array)=>text(unpack(data).get("graph.txt")!);
const archive=(s:Syntax)=>sample(s==="en"?"rain-garden.en.cgraph":"rain-garden.zh-CN.cgraph");
const header=(s:Syntax)=>s==="en"?EN_VERSION:VERSION;
const authored="Title = \"学校\" | [Relations]\n[细节] → Document = text";
const reference=await readDocument(await archive("zh"));
for(const source of ["en","zh"] as const){
  const data=await archive(source);
  const doc=await readDocument(data);
  const other=source==="zh"?"en":"zh";
  assert.equal(doc.graph.syntax,source);
  assert.deepEqual({...doc.graph,syntax:"zh"},reference.graph);
  assert.deepEqual(doc.layout,reference.layout);
  assert.deepEqual(doc.attachments,reference.attachments);
  assert.equal(raw(data),text(await sample((source==="en"?"en":"zh-CN")+"/graph.txt")));
  assert.equal(doc.attachments.length,1);
  const draft=insertion(doc,false);
  const node=draft.nodes.find(n=>n.id==="garden")!;
  node.content=authored;
  doc.graph.nodes.get("garden")!.fields["X.Custom"]={Content:"正文",Members:["成员"],attachment:"附件"};
  for (const ui of ["zh-CN","en"] as const){
    setUiLanguage(ui);
    for (const mode of ["save","copy","convert"]){
      const target=mode==="convert"?other:source;
      const files=await encodeDocument(doc,draft,mode!=="save",mode==="convert"?target:undefined);
      const serialized=raw(files.bytes);
      assert.equal(serialized.split("\n")[0],header(target));
      assert.equal(getUiLanguage(),ui);
      assert.equal(doc.graph.syntax,source);
      assert.equal(files.graph.syntax,target);
      assert.equal(files.graph.header.文档===doc.graph.header.文档,mode==="save");
      const opened=await readDocument(files.bytes);
      assert.equal(opened.graph.syntax,target);
      assert.equal(opened.detail.nodes.find(n=>n.id==="garden")!.content,authored);
      assert.equal(opened.detail.nodes.find(n=>n.id==="garden")!.media![0].url,node.media![0].url);
      assert.deepEqual(opened.graph.nodes.get("garden")!.fields["X.Custom"],doc.graph.nodes.get("garden")!.fields["X.Custom"]);
      assert.deepEqual(opened.graph.edges.get("e2")!.fields.附件,["m1"]);
      assert.deepEqual(opened.graph.groups,doc.graph.groups);
      assert.deepEqual(opened.detail.edges,draft.edges);
      assert.deepEqual(opened.attachments,doc.attachments);
      assert.equal([...opened.files.keys()].filter(k=>k.startsWith("media/")).length,1);
      if(target==="en"){
        assert.match(serialized,/^Attachment\.m1 = /m);
        assert.match(serialized,/^  CanvasCard = .*"attachment":"m1"/m);
        assert.doesNotMatch(serialized,/^(?:  )?(?:正文|附件|图名|文档|画布卡片|成员|标签) = /mu);
      }
      const second=await encodeDocument(opened,insertion(opened,false));
      assert.equal(second.graph.syntax,target);
      assert.equal(second.graph.header.文档,opened.graph.header.文档);
      assert.equal(second.graph.nodes.get("garden")!.fields.正文,authored);
    }
  }
  const blank=emptyDocument(source);
  assert.equal(raw((await encodeDocument(blank,insertion(blank,false))).bytes).split("\n")[0],header(source));
}

setUiLanguage("en");
const english=raw(await archive("en"));
const chinese=raw(await archive("zh"));
const invalid=(find:string,replacement:string,pattern:RegExp)=>{
  assert(english.includes(find));
  assert.throws(()=>parseGraph(english.replace(find,replacement)),pattern);
};
invalid("[Details]","[细节]",/line|Details/);
invalid("RequiredFeatures = []",'RequiredFeatures = ["future"]',/unsupported/);
invalid("Title =", 'Title = "duplicate"\nTitle =',/Duplicate/);
invalid("Nodes = 4","Nodes = 123",/Nodes/);
invalid("Content =",'正文 = "conflict"\n  Content =',/reserved/);
invalid("Attachment.m1", "附件.m1",/reserved/);
invalid('"attachment":"m1"','"附件":"m1","attachment":"m1"',/reserved/);
invalid(EN_VERSION,VERSION,/line|Details/);
invalid(EN_VERSION,"Co-Growth CGraph/6",/5-draft/);
const extension=parseGraph(chinese.replace("[关系]",'Title = "draft.1 custom"\n[关系]'));
assert.equal(parseGraph(graphText(extension)).header.Title,"draft.1 custom");
assert.throws(()=>graphText({...extension,syntax:"en"}),/Title.*reserved/);
const edgeCases=parseGraph(chinese.replace('  正文 =', '  Content = "legacy field"\n  正文 ='));
assert.throws(()=>graphText({...edgeCases,syntax:"en"}),/Content.*reserved/);
const fields=reference.graph.nodes.get("garden")!.fields;
Object.assign(fields,{创建时间:"2026-01-01",说明:"Description",行为:"Behavior",界面:"Interface",接口:"API",能力:"Capability",端口:"Ports",角色:"Role",源端口:"SourcePort",目标端口:"TargetPort"});
const en=graphText({...reference.graph,syntax:"en"});
assert.match(en,/^  Behavior = "Behavior"$/m);
assert.deepEqual({...parseGraph("\uFEFF"+en.replace(/\n/g,"\r\n")),syntax:"zh"},reference.graph);
console.log("PASS CGraph English and Chinese syntax, UI-independent saves, explicit conversions, groups, media and reserved keys");
