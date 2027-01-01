import {documentText} from "./documentText";
export async function readMaterial(file:File,signal:AbortSignal){
  if(!file.size||file.size>20*1024*1024)throw Error("请选择 20 MB 以内、含有文字的文件。");
  if(/\.(pdf|docx)$/i.test(file.name))return documentText(file,signal);
  if(!/\.(txt|md|markdown|csv|json|jsonl|yaml|yml|xml|html|htm|css|js|mjs|cjs|ts|tsx|jsx|py|java|c|cpp|h|hpp|sql|log|ini|toml|rs|go)$/i.test(file.name))throw Error("请选择 PDF、DOCX、纯文本或支持的代码文件。");
  return new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());
}
