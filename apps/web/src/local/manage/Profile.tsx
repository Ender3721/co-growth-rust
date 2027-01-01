import {useEffect,useState} from "react";
import {ChevronLeft,ChevronRight,Plus} from "lucide-react";
import {cardEditorCreateRequestSchema,cardEditorCreateResponseSchema,cardEditorUpdateRequestSchema,cardEditorUpdateResponseSchema} from "@co-growth/contracts/card-editor";
import {GemArtwork,PersonalGemPreview} from "../../PersonalGem";
import type {PersonalGem,CollectedGem,GemScale} from "../../personalGemTypes";
import {intlLocale,t} from "../../i18n";
import {personalKinds,typeNames} from "../cardBrowse";
import {Confirm,Status,useDraft} from "./controls";
import {useManager,useRemote,useSubmit,type Location} from "./service";
import Questionnaire from "./Questionnaire";

type ProfileKind=typeof personalKinds[number];
type GemState={user:{id:string;display_name:string};gem:PersonalGem;preferences:{anonymous:boolean}};
type CardRow={id:string;version:number;title:string;card_type:ProfileKind};
type Card=CardRow&{content:string;summary:string;notes:string};
const scales:GemScale[]=["personality","learning","work_orientation"];
function Collection(){
  const items=useRemote<{gems:CollectedGem[]}>("gems"),submit=useSubmit();
  const [target,ask]=useState<CollectedGem>();
  return <section className="mg-card">
    <h3>{t("遇见的宝石")}</h3>
    <Status {...items}/>
    {items.data&&!items.data.gems.length&&<p className="mg-note">{t("还没有收藏其他人的宝石。")}</p>}
    {items.data?.gems.map(c=><div className="mg-between mg-entry" key={c.contributor.id}>
      <div className="mg-row"><GemArtwork gem={c.gem} size={48}/>
        <span>{c.contributor.display_name}<br/><small>{new Date(c.collected_at).toLocaleDateString(intlLocale())}</small></span></div>
      <button onClick={()=>{submit.clear();ask(c);}}>{t("移除")}</button>
    </div>)}
    {target&&<Confirm title={t("从遇见的宝石中移除")} close={()=>ask(undefined)} action="移除" disabled={submit.busy}
      confirm={()=>submit.run(async call=>{
        await call({action:"removeGem",id:target.contributor.id,confirmed:true});ask(undefined);items.reload();
      })}>
      <p>{target.contributor.display_name}</p><Status {...submit}/>
    </Confirm>}
  </section>;
}
function Gem({claim}:{claim:boolean}){
  const mine=useRemote<GemState>("gem"),m=useManager(),submit=useSubmit();
  const gem=mine.data?.gem,anonymous=!!mine.data?.preferences.anonymous;
  const [scale,select]=useState<GemScale>();
  const [start,auto]=useState(claim);
  const [notice,report]=useState("");
  const [portrait,describe]=useState(true);
  useEffect(()=>{if(start&&gem){auto(false);if(!gem.ready&&gem.missing[0])select(gem.missing[0]);}},[gem,start]);
  if(scale)return <Questionnaire key={scale} type={scale} cancel={()=>select(undefined)} saved={async()=>{
    select(undefined);report(t("已保存量表结果"));mine.reload();m.refresh();await m.account.sync("download");
  }}/>;
  return <>
    <Status {...mine}/>
    {notice&&<p className="mg-ok" role="status">{notice}</p>}
    {gem&&!mine.busy&&<section className="mg-card">
      <div className="mg-between"><h3>{mine.data?.user.display_name}</h3>
        {gem.ready&&<button type="button" aria-pressed={portrait} onClick={()=>describe(!portrait)}>
          {t(portrait?"收起个人画像":"查看个人画像")}</button>}
      </div>
      {gem.ready&&gem.appearance?(portrait?<PersonalGemPreview gem={gem}/>:<div className="mg-center"><GemArtwork gem={gem} size={148}/></div>):<>
        <p>{t("完成性格、学习和工作取向三份量表后就能生成你的宝石。")}</p>
        <div className="mg-row">{scales.map(id=><span key={id}>{gem.missing.includes(id)?"○ ":"✓ "}{t(typeNames[id])}</span>)}</div>
        <button disabled={!gem.missing.length} className="mg-primary" onClick={()=>select(gem.missing[0])}>{t("领取你的宝石")}</button>
      </>}
      <label className="mg-check"><input type="checkbox" checked={anonymous} disabled={submit.busy} onChange={()=>submit.run(async call=>{
        await call({action:"gemPreference",body:{anonymous:!anonymous}});mine.reload();m.refresh();return t("展示偏好已保存");
      })}/><span>{t("匿名参与")}<br/><small>{t("隐藏你在协作内容中的宝石展示。")}</small></span></label>
      <Status {...submit}/>
      <button type="button" onClick={()=>m.open("background")}>{t("查看和编辑个人背景卡")}</button>
    </section>}
    <Collection/>
  </>;
}
function Editor({card,done,cancel}:{card?:Card;done:()=>void;cancel:()=>void}){
  const [kind,choose]=useState<ProfileKind>(card?.card_type||"basic_info");
  const [title,rename]=useState(card?.title||""),[summary,sum]=useState(card?.summary||"");
  const [body,edit]=useState(card?.content||""),[notes,note]=useState(card?.notes||"");
  const [operation,rotate]=useState(()=>crypto.randomUUID());
  const submit=useSubmit();
  const dirty=card?card.title!==title||card.content!==body||card.notes!==notes||card.summary!==summary:!!(title||body||notes||summary);
  useDraft(dirty);
  return <form className="mg-stack" onChange={()=>{rotate(crypto.randomUUID());submit.clear();}} onSubmit={e=>{
    e.preventDefault();
    void submit.run(async call=>{
      if(card){
        const patch=cardEditorUpdateRequestSchema.parse({
          expected_version:card.version,...(card.content!==body?{operation_id:operation,content:body}:{}),
          ...(card.title!==title?{title:title.trim()}:{}),...(card.summary!==summary?{summary}:{}),
          ...(card.notes!==notes?{personal_understanding:notes}:{})
        });
        cardEditorUpdateResponseSchema.parse(await call({action:"editCard",id:card.id,body:patch}));
      }else{
        const value=cardEditorCreateRequestSchema.parse({
          card_type:kind,title:title.trim(),summary,content:body,personal_understanding:notes,
          source_type:"self_report",profile_data:{version:1,method:"manual"}
        });
        cardEditorCreateResponseSchema.parse(await call({action:"newCard",body:value}));
      }
      done();
    });
  }}>
    <div className="mg-grid">
      <label>{t("卡片类型")}<select disabled={!!card||submit.busy} value={kind} onChange={e=>choose(e.target.value as ProfileKind)}>
        {personalKinds.map(id=><option key={id} value={id}>{t(typeNames[id])}</option>)}</select></label>
      <label>{t("标题")}<input disabled={submit.busy} required maxLength={4000} value={title} onChange={e=>rename(e.target.value)}/></label>
    </div>
    <label>{t("摘要")}<textarea maxLength={12000} disabled={submit.busy} value={summary} onChange={e=>sum(e.target.value)}/></label>
    <label>{t("正文")}<textarea rows={8} maxLength={100000} disabled={submit.busy} value={body} onChange={e=>edit(e.target.value)}/></label>
    <label>{t("个人理解")}<textarea maxLength={50000} disabled={submit.busy} value={notes} onChange={e=>note(e.target.value)}/></label>
    <p className="mg-note">{t("文字编辑保留原有量表分数。要更新宝石，请重新填写相应量表。")}</p>
    <Status {...submit}/>
    <div className="mg-row mg-end">
      <button type="button" disabled={submit.busy} onClick={()=>{if(!dirty||confirm(t("放弃未保存的修改？")))cancel();}}>{t("取消")}</button>
      <button className="mg-primary" disabled={!dirty||!title.trim()||submit.busy}>{t("保存到个人空间")}</button>
    </div>
  </form>;
}
function Background(){
  const m=useManager();
  const [offset,page]=useState(0),[query,search]=useState("");
  const [editing,open]=useState(""),[scale,fill]=useState<GemScale>(),[message,note]=useState("");
  const index=useRemote<{items:CardRow[];more:boolean}>({action:"background",query:{q:query,offset:String(offset)}});
  const detail=useRemote<Card>(editing&&editing!=="new"?{action:"profileCard",id:editing}:null);
  function done(){open("");fill(undefined);index.reload();note(t("已保存到个人空间"));m.refresh();void m.account.sync("download");}
  if(scale)return <Questionnaire type={scale} saved={done} cancel={()=>fill(undefined)}/>;
  if(editing)return editing==="new"||detail.data?<Editor card={detail.data} done={done} cancel={()=>open("")}/>:<>
    <Status {...detail}/><button onClick={()=>open("")}>{t("返回")}</button></>;
  return <>
    <div className="mg-between">
      <h3>{t("我的背景卡")}</h3>
      <button className="mg-primary" onClick={()=>open("new")}><Plus size={16}/>{t("写背景卡")}</button>
    </div>
    {message&&<p role="status" className="mg-ok">{message}</p>}
    <details><summary>{t("填写或重做量表")}</summary>
      <div className="mg-row">{scales.map(id=><button key={id} onClick={()=>fill(id)}>{t(typeNames[id])}</button>)}</div>
    </details>
    <input type="search" aria-label={t("搜索背景卡")} placeholder={t("搜索背景卡")} maxLength={200} value={query}
      onChange={e=>{page(0);search(e.target.value);}}/>
    <p className="mg-note">{t("这里只显示未锁定的个人背景卡。")}</p>
    <Status {...index}/>
    {index.data&&!index.data.items.length&&<p>{t("没有符合条件的背景卡。")}</p>}
    {index.data?.items.map(v=><div className="mg-between mg-entry" key={v.id}>
      <div><b>{v.title||t("无标题")}</b><br/><small>{t(typeNames[v.card_type])} · v{v.version}</small></div>
      <button onClick={()=>open(v.id)}>{t("编辑")}</button>
    </div>)}
    {(offset>0||index.data?.more)&&<div className="mg-row">
      <button disabled={!offset} onClick={()=>page(offset-50)}><ChevronLeft size={15}/>{t("上一页")}</button>
      <button disabled={!index.data?.more} onClick={()=>page(offset+50)}>{t("下一页")}<ChevronRight size={15}/></button>
    </div>}
  </>;
}
export default function Profile({route}:{route:Location}){
  return route.page==="gem"?<Gem claim={route.mode==="claim"}/>:<Background/>;
}
