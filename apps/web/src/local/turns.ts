import type {Piece} from "./draft";
export function turns(input:string):Piece[]{
  const items:Piece[]=[];
  for(const line of input.replace(/\r\n?/g,"\n").split("\n")){
    const match=/^\s*([^\s:：]{1,24})\s*[:：]\s*(.+)/.exec(line);
    if(match)items.push({title:match[1],content:match[2].trim()});
    else if(items.length)items[items.length-1].content+="\n"+line;
    else if(line.trim())items.push({title:"对话背景",content:line.trim()});
  }
  return items.map(item=>({...item,content:item.content.trim()}));
}
