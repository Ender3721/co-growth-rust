export async function readFile(file:File){
  if(!/\.(?:md|markdown|txt)$/i.test(file.name)||file.size>1024*1024)throw Error("请选择不超过 1 MB 的 .txt 或 .md 文件。");
  try{return new TextDecoder("utf-8",{fatal:true}).decode(await file.arrayBuffer());}
  catch{throw Error("请先将文件另存为 UTF-8 文本。");}
}
