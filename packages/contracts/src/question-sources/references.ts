/** One source index shared by model context, HTTP/SSE replies and saved card Markdown. */
export type ReferenceSource={title:string;url:string;provider?:string};
export const referenceIndexMarker='<!-- cg-reference-index -->';
const heading='### 参考资料（按来源分类）';
export function referenceSourceName(provider?:string){
 const names:Record<string,string>={'personal-library':'个人','personal':'个人',tavily:'Tavily',zhihu:'知乎站内',zhihu_global:'知乎全网'};
 return names[provider||'']||(provider&&provider!=='multiple'?provider.replace(/[\[\]<>\r\n`*_\\]/g,' ').replace(/\s+/g,' ').trim().slice(0,80):'联网')||'联网';
}
export function indexedSources(sources:readonly ReferenceSource[],fallbackProvider?:string){
 const counts=new Map<string,number>(),identities=new Map<string,{category:string;number:number}>();
 return sources.map(source=>{let identity=identities.get(source.url);if(!identity){const category=referenceSourceName(source.provider||fallbackProvider),number=(counts.get(category)||0)+1;counts.set(category,number);identity={category,number};identities.set(source.url,identity);}return {...source,...identity,citation:`[${identity.category} ${identity.number}]`};});
}
export function splitReferenceIndex(answer:string){
 const outsideCode=answer.replace(/(`{3,}|~{3,})[^\n]*\n[\s\S]*?\1|(`+)[^`]*?\2/g,block=>' '.repeat(block.length));
 const at=outsideCode.search(/^<!-- cg-reference-index -->\r?\n### 参考资料（按来源分类）(?:\r?\n|$)/m);if(at<0)return {body:answer,footer:''};
 return {body:answer.slice(0,at).trimEnd(),footer:answer.slice(at+referenceIndexMarker.length).trim().replace(/^### 参考资料（按来源分类）\s*/, '')};
}
function joinIndex(body:string,footer:string){return footer?body.trimEnd()+'\n\n'+referenceIndexMarker+'\n'+heading+'\n\n'+footer.trim():body;}
export function combineReferenceParts(parts:readonly (string|undefined)[]){
 const split=parts.filter((p):p is string=>Boolean(p)).map(splitReferenceIndex);
 return joinIndex(split.map(p=>p.body).filter(Boolean).join('\n\n'),[...new Set(split.map(p=>p.footer).filter(Boolean))].join('\n\n'));
}
const markdownText=(s:string)=>s.replace(/[\r\n]+/g,' ').replace(/[\\[\]*_~`<>]/g,'\\$&');
const markdownUrl=(s:string)=>s.replace(/[()<>\\\s]/g,c=>encodeURIComponent(c));
/** Normalize old numeric web markers, without modifying code, links, math or reference definitions. */
export function normalizeSourceCitations(answer:string,sources:readonly ReferenceSource[],fallbackProvider?:string){
 if(/^\s*(?:<!doctype|<html)/i.test(answer))return answer;
 const indexed=indexedSources(sources,fallbackProvider);
 return answer.replace(/(`{3,}|~{3,})[^\n]*\n[\s\S]*?\1|(`+)[^`]*?\2|\$\$[\s\S]*?\$\$|\$[^\n$]+\$|\[[^\]\n]*\]\([^\n]*?\)|^\s*\[[^\]\n]+\]:[^\n]*|\[(?:网页\s*|联网\s*)?(\d+)\]/gm,(whole,_fence,_inline,n,offset)=>{
  if(n===undefined||/[A-Za-z0-9_\\]/.test(answer[Number(offset)-1]||' '))return whole;
  return indexed[Number(n)-1]?.citation||whole;
 });
}
export function appendSourceIndex(answer:string,sources:readonly ReferenceSource[],fallbackProvider?:string,kind:'web'|'personal'='web'){
 if(/^\s*(?:<!doctype|<html)/i.test(answer)||!sources.length)return answer;
 const {body,footer}=splitReferenceIndex(answer),groups=new Map<string,string[]>(),seen=new Set<string>();
 for(const source of indexedSources(sources,fallbackProvider)){
  if(!source.url||!(/^(?:https?:\/\/|\/#card\/)/i.test(source.url)))continue;
  const url=markdownUrl(source.url);if(seen.has(url)||footer.includes(`](${url})`)||footer.includes(`](${url} "`))continue;seen.add(url);
  let host='';try{host=new URL(source.url).hostname;}catch{/* Local card link. */}
  const title=markdownText([host,source.title].filter(Boolean).join(' · ').slice(0,240));
  groups.set(source.category,[...(groups.get(source.category)||[]),`- ${markdownText(source.citation)} [${title}](${url})`]);
 }
 if(!groups.size)return answer;
 const sections=[...groups].map(([name,lines])=>`#### ${markdownText(name)}\n\n${kind==='personal'?'本轮提供的材料，不表示全部被引用。':'依据搜索返回片段。'}\n\n${lines.join('\n')}`).join('\n\n');
 return joinIndex(body,[footer,sections].filter(Boolean).join('\n\n'));
}
export function answerWithSourceIndex(parts:readonly (string|undefined)[],sources:readonly ReferenceSource[],fallbackProvider?:string){
 const combined=combineReferenceParts(parts),split=splitReferenceIndex(combined);
 return appendSourceIndex(joinIndex(normalizeSourceCitations(split.body,sources,fallbackProvider),split.footer),sources,fallbackProvider);
}
