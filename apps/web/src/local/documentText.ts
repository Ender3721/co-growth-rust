import {unzipSync} from "fflate";

export type PageProgress = (page:number, total:number, empty:boolean)=>void;
const maxXml=8*1024*1024;
const noText="没有可提取的正文。扫描件需要先做文字识别。";
const large="文档文字太多，请拆成小文件再读取。";

function docx(bytes:Uint8Array) {
  // Only body text is material. Never follow external relationships or
  // expand other archive entries such as images or embedded documents.
  const invalid="读不到 DOCX 正文，请检查文件或另存为未加密的 DOCX。";
  const path="word/document.xml";
  let body:Uint8Array|undefined;
  try {
    let matches=0;
    const entries=unzipSync(bytes,{filter:entry=>{
      if(entry.name!==path)return false;
      if(++matches>1||entry.originalSize>maxXml)throw Error();
      return true;
    }});
    body=entries[path];
  } catch {throw Error(invalid);}
  if(!body?.length||body.length>maxXml)throw Error(invalid);
  let xml:string;
  try {xml=new TextDecoder("utf-8",{fatal:true}).decode(body);}
  catch {throw Error(invalid);}
  if(/<!DOCTYPE|<!ENTITY/i.test(xml))throw Error(invalid);
  const doc=new DOMParser().parseFromString(xml,"application/xml");
  const root=doc.documentElement;
  if(root.localName!=="document"||doc.getElementsByTagName("parsererror").length)throw Error(invalid);
  const ns=root.namespaceURI;
  const paragraphs:string[]=[];
  let parts:string[]=[],size=0;
  const finish=()=>{
    const text=parts.join("").trim();
    parts=[];
    if(!text)return;
    size+=text.length+2;
    if(size>1024*1024+2)throw Error(large);
    paragraphs.push(text);
  };
  // Word can split a single word across styled runs. Preserve explicit tabs
  // and soft breaks, skip deleted revisions and keep paragraph boundaries.
  const walk=doc.createTreeWalker(root,NodeFilter.SHOW_ELEMENT,{acceptNode(node){
    const el=node as Element;
    if(el.namespaceURI!==ns)return NodeFilter.FILTER_SKIP;
    return ["del","moveFrom"].includes(el.localName)?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT;
  }});
  for(let el=walk.nextNode();el;el=walk.nextNode()){
    switch((el as Element).localName){
      case "p": finish();break;
      case "t": parts.push(el.textContent??"");break;
      case "tab": parts.push("\t");break;
      case "br": case "cr": parts.push("\n");break;
      case "noBreakHyphen": parts.push("\u2011");break;
    }
  }
  finish();
  return paragraphs.join("\n\n");
}

export async function documentText(file:File,signal:AbortSignal,progress?:PageProgress) {
  signal.throwIfAborted();
  if(!file.size||file.size>20*1024*1024)throw Error("请选择不超过 20 MB 且含有文字的 PDF 或 DOCX 文件。");
  let text:string;
  if(/\.pdf$/i.test(file.name)){
    const {readPdf}=await import("../readPdf");
    signal.throwIfAborted();
    try {
      text=await readPdf(file,signal,key=>key,undefined,progress);
      text=text.replace(/[ \t]+\n/g,"\n").replace(/\n{3,}/g,"\n\n");
    } catch(e){
      signal.throwIfAborted();
      if(e instanceof Error&&e.name==="PasswordException")throw Error("PDF 已加密，请先在本机另存为未加密的副本。");
      if(e instanceof Error&&["PDF 页数过多，请拆分后分析","文件文本超过 40 万字符，请拆分后分析"].includes(e.message))throw e;
      throw Error("无法读取 PDF。请检查文件，或粘贴其中的文字。");
    }
  } else if(/\.docx$/i.test(file.name)){
    const bytes=await file.arrayBuffer();
    signal.throwIfAborted();
    text=docx(new Uint8Array(bytes));
  } else throw Error("请选择不超过 20 MB 且含有文字的 PDF 或 DOCX 文件。");
  signal.throwIfAborted();
  text=text.replace(/\0/g,"").trim();
  if(!text)throw Error(noText);
  return text;
}
