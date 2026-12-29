import type {Piece} from "./draft";

// Keep timestamps, links and Windows paths in the speaker's text.
function speaker(line:string) {
  const match=/^\s*([^:：\r\n]{1,48})[:：](.*)$/.exec(line);
  if(!match)return;
  const name=match[1].trim(),body=match[2].trim();
  if(!name||name.length>40||/^(?:https?|ftp|mailto|file|tel)$/i.test(name)||
      /^[a-z]$/i.test(name)&&/^[/\\]/.test(body)||
      /^\[?\d{1,2}$/.test(name)&&/^\d{2}(?:\D|$)/.test(body))return;
  return {title:name,content:body};
}

export function turns(input:string,contextTitle="对话背景"):Piece[]{
  const items:Piece[]=[];
  const lines=input.replace(/\r\n?/g,"\n").split("\n");
  let block:string[]=[];
  let title=contextTitle;
  function flush(){
    const content=block.join("\n").trim();
    if(content)items.push({title,content});
    block=[];
  }
  for(let i=0;i<lines.length;i++){
    const line=lines[i],part=speaker(line);
    // Allow a label on its own line. Preserve an isolated empty label as
    // text instead of silently creating an empty card or losing its content.
    if(part&&(part.content||i+1<lines.length&&lines[i+1].trim()&&!speaker(lines[i+1]))){
      flush();title=part.title;
      if(part.content)block.push(part.content);
    }else block.push(line);
  }
  flush();
  return items;
}
