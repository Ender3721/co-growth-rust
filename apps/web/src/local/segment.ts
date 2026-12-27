import type {Piece} from "./draft";
export function segment(input:string):Piece[]{
  return input.replace(/\r\n?/g,"\n").split(/\n[ \t]*\n+/).map(s=>s.trim()).filter(Boolean).map(content=>({
    title:content.split("\n",1)[0].replace(/^#+\s*/,"").slice(0,45).replace(/[\uD800-\uDBFF]$/,"")||"文档段落",content
  }));
}
