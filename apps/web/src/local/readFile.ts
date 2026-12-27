import {documentText,type PageProgress} from "./documentText";

export async function readFile(file:File,signal:AbortSignal,progress?:PageProgress){
  if(/\.(?:docx|pdf)$/i.test(file.name))return documentText(file,signal,progress);
  if(!/\.(?:md|markdown|txt)$/i.test(file.name)||file.size>1024*1024)
    throw Error("请选择 1 MB 以内的 TXT 或 Markdown，或 20 MB 以内的 PDF 或 DOCX。");
  const bytes=await file.arrayBuffer();
  signal.throwIfAborted();
  let text:string;
  try {text=new TextDecoder("utf-8",{fatal:true}).decode(bytes);}
  catch {throw Error("请先将文件另存为 UTF-8 文本。");}
  if(!text.trim())throw Error("文件中没有可提取的文字。");
  return text;
}
