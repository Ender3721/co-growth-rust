// The local list and the public feed receive excerpts that may end mid-link.
// Keep network locations, attachment ids and drawing placeholders out of previews.
export function snippet(source:string){
  let image="";
  const text=source.replace(/\r\n?/g,"\n")
    .replace(/!\[([^\]\n]*)\]\((?:[^)\n]*)(?:\)|$)/gm,(_,alt:string)=>{
      image ||=alt.trim()||"图片";
      return "";
    })
    .replace(/\[([^\]\n]+)\]\([^\n)]*(?:\)|$)/gm,"$1")
    .replace(/(?:attachment:|data:image\/)\S*/gi,"")
    .replace(/^[ \t]*(?:画布图形[ \t]*)+(?:\.{3}|…)?[ \t]*$/gm,"")
    .replace(/(?:画布图形\s*){2,}/g," ")
    .replace(/<img\b[^>]*(?:>|$)/gi,"")
    .replace(/\n\s*\n/g,"\n").trim();
  const fence=/^(?:\x60{3}|~~~)([\w+-]*)[ \t]*\n?/.exec(text);
  const code=!!fence||/^(?:from [\w.]+ import |import [\w{*]+|(?:async )?def \w+\(|(?:export )?(?:function|const|let) \w+|#include\s*[<"])/.test(text);
  const body=code?text.slice(fence?.[0].length??0).replace(/\n(?:\x60{3}|~~~)\s*$/,"").trimEnd()
    :text.replace(/^[ \t]*(?:#{1,6}|>)\s+/gm,"")
         .replace(/(\*\*|~~|\x60)(.+?)\1/g,"$2").trim();
  return {body,code,image,language:fence?.[1]||""};
}
