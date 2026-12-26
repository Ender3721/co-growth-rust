import {useState} from "react";
import type {Runtime} from "./runtime";
import {segment} from "./segment";
import {turns} from "./turns";
import {star} from "./star";
import {chain} from "./chain";
import type {Commit,Proposal} from "./draft";
import {Source} from "./Source";

export function Generate({runtime:r,busy,commit,configure}:{runtime:Runtime;busy:boolean;commit:Commit;configure:()=>void}){
  const [text,edit]=useState("");
  const [draft,show]=useState<Proposal>();
  const [error,say]=useState("");
  const {bound}=r.report;
  const byTurn=bound.split?.[0]==="text.turn";
  const byStar=bound.organize?.[0]==="graph.star";
  function generate(){
    const items=(byTurn?turns:segment)(text);
    say("");
    if(!items.length||items.length>200||items.some(n=>n.content.length>20000)){
      say("每次可预览 1 至 200 张卡片，单张正文最多 2 万字。");return;
    }
    show({items,links:(byStar?star:chain)(items)});
  }
  return <>
    <div className="lc-row"><span>{byTurn?"按发言人":"按空行分段"} · {byStar?"首段发散":"依次连接"}</span><button onClick={configure}>更换方式</button></div>
    {draft?<><p>将加入 {draft.items.length} 张卡片和 {draft.links.length} 条结构线。</p>
      <div className="lc-buttons"><button className="lc-primary" disabled={busy} onClick={()=>commit(draft)}>确认放入画布</button>
        <button disabled={busy} onClick={()=>show(undefined)}>修改材料</button></div>
      {draft.items.map((m,i)=><article className="lc-fragment" key={i}><h4>{i+1} · {m.title}</h4>
        <p className="lc-copy">{m.content}</p>{i>0&&<small>连接自第 {draft.links[i-1].from+1} 张</small>}</article>)}</>
      :<><p>{byTurn?"每轮以「说话人：内容」开头。":"每两个段落之间留一行空白。"}</p>
        <Source file={!!bound.document?.length} value={text} update={edit}/>
        {error&&<p role="alert">{error}</p>}
        <button className="lc-primary" disabled={!text.trim()} onClick={generate}>预览结果</button></>}
  </>;
}
