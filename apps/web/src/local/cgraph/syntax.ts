import {t} from "../../i18n";

// A syntax belongs to the document, never to the current UI session.
// Keep the draft.1 vocabulary as the in-memory keys used by the canvas adapter.
export const dialects = {
  zh: {version:"Co-Growth CGraph/5-draft.1", extended:"Co-Growth CGraphX/1-draft.1", relations:"[关系]", details:"[细节]"},
  en: {version:"Co-Growth CGraph/5-draft.2", extended:"Co-Growth CGraphX/1-draft.2", relations:"[Relations]", details:"[Details]"},
} as const;
export type Syntax = keyof typeof dialects;
export type GraphFormat = "cgraph"|"cgraphx";
export function versionLine(format:GraphFormat,syntax:Syntax){
  return format==="cgraphx"?dialects[syntax].extended:dialects[syntax].version;
}

function vocabulary(keys:Record<string,string>){
  const encode=new Map(Object.entries(keys));
  const decode=new Map(Array.from(encode,([key,value])=>[value,key]));
  return {encode,decode};
}
const dates={创建时间:"Created",修改时间:"Modified"};
const header=vocabulary({
  文档:"Document",图名:"Title",...dates,来源:"Source",节点:"Nodes",关系:"Relations",
  包络:"Groups",编码:"Encoding",必需特性:"RequiredFeatures",
});
const details=vocabulary({
  正文:"Content",行为:"Behavior",说明:"Description",附件:"Attachments",成员:"Members",
  画布卡片:"CanvasCard",画布连线:"CanvasEdge",标签:"Label",...dates,端口:"Ports",
  源端口:"SourcePort",目标端口:"TargetPort",界面:"Interface",接口:"API",角色:"Role",能力:"Capability",
});

type Direction = "encode"|"decode";
function collision(key:string):never {
  throw Error(t("字段「{0}」与目标语法的保留字冲突，请保留原语法或更改字段名。",key));
}

// Only this path inside a JSON value is language-dependent. Never translate
// metadata supplied by the author, even when it contains a reserved word.
function cardMedia(value:unknown,direction:Direction):unknown {
  if(!value||typeof value!=="object"||!("media" in value)||!Array.isArray(value.media))return value;
  const [from,to]=direction==="encode"?["附件","attachment"]:["attachment","附件"];
  return {...value,media:value.media.map(item=>{
    if(!item||typeof item!=="object"||Array.isArray(item))return item;
    if(Object.prototype.hasOwnProperty.call(item,to))collision("CanvasCard.media[]."+to);
    if(!Object.prototype.hasOwnProperty.call(item,from))return item;
    const {[from]:id,...other}=item;
    return {...other,[to]:id};
  })};
}

export function property(syntax:Syntax,direction:Direction,isHeader:boolean,key:string,value:unknown):[string,unknown]{
  if(syntax==="zh")return [key,value];
  const table=isHeader?header:details;
  const writing=direction==="encode";
  if(isHeader){
    const [from,to]=writing?["附件.","Attachment."]:["Attachment.","附件."];
    if(key.startsWith(from))return [to+key.slice(from.length),value];
    if(key.startsWith(to))collision(key);
  }
  // A draft.1 extension named 'Content', for example, must never silently
  // replace the user's body when converting to English.
  if(table[writing?"decode":"encode"].has(key))collision(key);
  const mapped=table[direction].get(key)??key;
  if(!isHeader && (writing?key:mapped)==="画布卡片")value=cardMedia(value,direction);
  return [mapped,value];
}
