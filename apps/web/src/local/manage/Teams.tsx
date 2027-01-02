import {useEffect,useState} from "react";
import {ArrowRight,Check,Cloud,FolderPlus,Pencil,Plus,UsersRound} from "lucide-react";
import {t} from "../../i18n";
import {Confirm,Status,Tabs,useDraft} from "./controls";
import {useManager,useRemote,useSend,useSubmit,type Workspace,type Spaces,type Location} from "./service";
import {Geometry} from "../online/SharedSnapshot";
import type {SourceItem} from "@co-growth/contracts/question-sources";
import {PickCard} from "./PickCard";
import {useStableCopy} from "./copies";

export const roles={owner:"负责人",admin:"管理员",editor:"编辑",viewer:"只读"};
type Role=keyof typeof roles;
type Member={id:string;email:string;display_name:string;role:Role;status:string};
type TeamProps={team:Workspace;reload:()=>void};
const title=(m:Member)=>m.display_name||m.email;
const permitted=(team:Workspace)=>!team.shared_personal&&(team.role==="owner"||team.role==="admin");
function EditTeam({team,done}:{team?:Workspace;done:(id?:string)=>void}){
  const [name,set]=useState(team?.name||""),[description,describe]=useState(team?.description||"");
  const edit=useSubmit(),m=useManager();
  useDraft(name!==(team?.name||"")||description!==(team?.description||""));
  return <form className="mg-card" onSubmit={e=>{
    e.preventDefault();
    if(name.trim().length<2)return;
    void edit.run(async call=>{
      const result=await call<{id:string}>({action:team?"renameTeam":"newTeam",id:team?.id,body:{name:name.trim(),description:description.trim()}});
      if(!result.id||team&&team.id!==result.id)throw Error(t("保存未生效，请重试。"));
      m.dirty(false);m.refresh();done(result.id);
    });
  }}>
    <h3>{t(team?"修改团队信息":"新建团队")}</h3>
    <label>{t("团队名称")}<input required minLength={2} maxLength={120} value={name} disabled={edit.busy} onChange={e=>set(e.target.value)} autoFocus/></label>
    <label>{t("团队介绍")}<textarea rows={3} maxLength={1000} value={description} disabled={edit.busy} onChange={e=>describe(e.target.value)}/></label>
    <Status {...edit}/>
    <div className="mg-row">
      <button type="submit" className="mg-primary" disabled={edit.busy||name.trim().length<2}>{t(team?"保存修改":"创建团队")}</button>
      <button type="button" disabled={edit.busy} onClick={()=>done()}>{t("取消")}</button>
    </div>
  </form>;
}

function Members({team,reload,list}:TeamProps&{list:ReturnType<typeof useMembers>}){
  const {account,close}=useManager(),self=account.device!.account;
  const edit=useSubmit();
  const [email,type]=useState(""),[role,choose]=useState<Role>("viewer");
  const [confirm,ask]=useState<{action:"exclude"|"transfer"|"member";target?:Member;role?:Role;email:string}>();
  const admin=permitted(team),owner=team.role==="owner";
  const personal=team.type==="personal"||team.shared_personal;
  const seats:Role[]=personal?["viewer"]:owner?["viewer","editor","admin"]:["viewer","editor"];
  function options(){return seats.map(r=><option key={r} value={r}>{t(roles[r])}</option>);}
  function accept(){
    if(!confirm)return;
    const {action,target}=confirm;ask(undefined);
    void edit.run(async call=>{
      const body=action==="member"?{email:confirm.email,role:confirm.role}:action==="transfer"?{member_id:target!.id}:undefined;
      const result=await call<{ok?:boolean;id?:string;role?:Role}>({action,id:team.id,target:target?.id,body,confirmed:true});
      if(action==="member"&&(!result.id||result.role!==confirm.role)||action!=="member"&&!result.ok)throw Error(t("请刷新成员列表后核对。"));
      if(action==="member"){type("");choose("viewer");}
      if(action==="exclude"&&target?.id===self)close();
      else list.reload();
      reload();return t("成员信息已更新");
    });
  }
  return <>
    {admin&&<form className="mg-card" onSubmit={e=>{
      e.preventDefault();if(!email.trim())return;
      ask({action:"member",email:email.trim(),role});
    }}>
      <h4>{t("添加成员")}</h4>
      {personal&&<small>{t("加入的成员可查看知识卡，其他卡片需要逐张开启共享。")}</small>}
      <div className="mg-grid">
        <label>{t("已注册邮箱")}<input type="email" required maxLength={255} value={email} onChange={e=>type(e.target.value)} disabled={edit.busy}/></label>
        <label>{t("成员权限")}<select value={role} onChange={e=>choose(e.target.value as Role)} disabled={edit.busy}>{options()}</select></label>
      </div>
      <div><button type="submit" disabled={edit.busy||!email.trim()} className="mg-primary"><Plus size={15}/>{t("添加成员")}</button></div>
    </form>}
    <Status {...list}/><Status {...edit}/>
    {list.data?.members.map(row=>{
      const me=row.id===self;
      const canManage=admin&&row.role!=="owner"&&(owner||row.role!=="admin");
      return <div className="mg-entry" key={row.id}>
        <div className="mg-between"><div><strong>{title(row)}{me&&" · "+t("我")}</strong><br/><small>{row.email}</small></div>
          {canManage&&!me&&!personal?<label>{t("成员权限")}<select aria-label={t("调整 {0} 的权限",title(row))} value={row.role} disabled={edit.busy}
            onChange={e=>ask({action:"member",email:row.email,target:row,role:e.target.value as Role})}>{options()}</select></label>:<span>{t(roles[row.role])}</span>}
        </div>
        {(canManage||me&&row.role!=="owner")&&<div className="mg-row">
          {owner&&!personal&&!me&&<button disabled={edit.busy} onClick={()=>ask({action:"transfer",target:row,email:row.email})}>{t("转让负责人")}</button>}
          <button className="mg-danger" disabled={edit.busy} onClick={()=>ask({action:"exclude",target:row,email:row.email})}>
            {t(me?"退出团队":"移除成员")}</button>
        </div>}
      </div>;
    })}
    {confirm&&<Confirm title={t(confirm.action==="member"?"确认设置成员权限？":confirm.action==="transfer"?"确认转让团队？":confirm.target?.id===self?"确认退出团队？":"确认移除成员？")}
      close={()=>ask(undefined)} confirm={accept}>
      <p>{team.name} · {confirm.email}</p>
      <p>{confirm.action==="member"?t("该账号将立即以「{0}」身份访问团队。已加入时会更新原权限。",t(roles[confirm.role!])):
        confirm.action==="transfer"?t("对方将成为负责人，你将成为管理员。"):t("移除后将无法再访问此空间。")}</p>
    </Confirm>}
  </>;
}
type Card={id:string;title:string;card_type:string;summary?:string;owner_name?:string;owner_id?:string;source?:string};
type Page={cards:Card[];has_more?:boolean;next_offset?:number;shared_card_ids?:string[]};
function useMembers(id:string){
  return useRemote<{members:Member[]}>({action:"members",id});
}
function useCanvases(team_id:string){
  return useRemote<{canvases:CanvasRow[]}>({action:"canvases",query:{team_id}});
}
function useCards(team:Workspace){
  const personal=team.type==="personal";
  const {account}=useManager();
  const allowed=!personal||account.workspaceAccess;
  const send=useSend();
  const [data,set]=useState<Card[]>();
  const [error,report]=useState("");
  const [revision,bump]=useState(0);
  const reload=()=>bump(previous=>previous+1);
  useEffect(()=>{
    if(!allowed){set(undefined);return;}
    const task=new AbortController();
    report("");set(undefined);
    const run=async()=>{
      const cards=new Map<string,Card>();
      let offset=0;
      while(!task.signal.aborted){
        const query={limit:"200",offset:String(offset)};
        const page=await send<Page>(personal?{action:"personalCards",query}:{action:"teamCards",id:team.id,query},task.signal);
        for(const row of page.cards)cards.set(row.id,row);
        if(!page.has_more){set([...cards.values()]);return;}
        if(!page.cards.length||!page.next_offset||page.next_offset<=offset)throw Error(t("读取失败"));
        offset=page.next_offset;
      }
    };
    void run().catch(err=>{if(!task.signal.aborted)report(err instanceof Error?err.message:t("读取失败"));});
    return ()=>task.abort();
  },[team.id,personal,allowed,send,revision]);
  return {data:allowed?data:undefined,error,busy:allowed&&!data&&!error,reload};
}
type CardProps=TeamProps&{list:ReturnType<typeof useCards>};
function PersonalCards({team,list}:CardProps){
  const {account,open}=useManager();
  const state=useRemote<Page>(account.workspaceAccess?{action:"teamCards",id:team.id,query:{limit:"1"}}:null);
  const change=useSubmit();
  const [q,filter]=useState("");
  const [chosen,choose]=useState<Card>();
  const [limit,more]=useState(50);
  const shared=new Set(state.data?.shared_card_ids);
  const results=list.data?.filter(card=>card.title.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()));
  if(!account.workspaceAccess)return <button onClick={()=>open("access")}>{t("管理个人空间的分享权限")}</button>;
  return <>
    <small>{t("知识卡默认共享。背景卡、工程卡只有解锁后，空间成员才可查看。")}</small>
    <Status {...list}/><Status {...state}/><Status {...change}/>
    <input type="search" aria-label={t("搜索空间卡片")} placeholder={t("搜索空间卡片")} value={q}
      onChange={event=>{filter(event.target.value);more(50);}}/>
    {results&&!results.length&&<p className="mg-dim">{t("未找到卡片")}</p>}
    {results?.slice(0,limit).map(card=>{
      const on=shared.has(card.id);
      return <div className="mg-entry" key={card.id}>
        <div className="mg-between"><div><strong>{card.title}</strong><br/>
          <small>{card.card_type==="knowledge"?t("知识 · 默认共享"):!state.data?"—":t(on?"已共享":"仅自己可见")}</small></div>
          {card.card_type!=="knowledge"&&team.role==="owner"&&<button disabled={!state.data||!!state.error||state.busy||change.busy}
            aria-label={t(on?"取消共享：":"解锁共享：")+card.title} onClick={()=>choose(card)}>{t(on?"取消共享":"解锁共享")}</button>}
        </div>
      </div>;
    })}
    {results&&results.length>limit&&<button onClick={()=>more(limit+50)}>{t("更多")}</button>}
    {chosen&&<Confirm title={t(shared.has(chosen.id)?"取消共享":"解锁共享")} close={()=>choose(undefined)}
      confirm={()=>{
        const enabled=!shared.has(chosen.id);
        choose(undefined);
        void change.run(async call=>{
          const result=await call<{ok:boolean;is_shared:boolean}>({action:"sharePersonalCard",id:team.id,target:chosen.id,body:{enabled},confirmed:true});
          if(!result.ok||result.is_shared!==enabled)throw Error(t("保存未生效，请重试。"));
          state.reload();return t(enabled?"已解锁，空间成员现在可以查看这张卡片":"已取消共享，空间成员无法再读取这张卡片");
        });
      }}><p>{team.name} · {chosen.title}</p></Confirm>}
  </>;
}
function TeamKnowledge({team,list}:CardProps){
  const edit=useSubmit(),copy=useStableCopy(),{account}=useManager();
  const [target,choose]=useState<SourceItem>(),[remove,ask]=useState<Card>(),[show,set]=useState(false);
  const write=team.type==="organization"&&!team.shared_personal&&team.role!=="viewer";
  const [q,filter]=useState("");
  const [limit,more]=useState(50);
  const results=list.data?.filter(c=>(c.title+" "+(c.summary||"")).toLowerCase().includes(q.toLowerCase()));
  return <>
    {write&&account.workspaceAccess&&<div>
      <button onClick={()=>set(!show)} aria-expanded={show} disabled={edit.busy}><Plus size={15}/>{t("从个人空间复制卡片")}</button>
      {show&&<section className="mg-card">
        <PickCard value={target} change={choose} disabled={edit.busy}/>
        <p>{t("发送独立副本，团队成员可见。以后修改原卡不会影响副本。")}</p>
        <button className="mg-primary" disabled={edit.busy||!target} onClick={()=>void edit.run(async call=>{
          await copy(call,"teamCopy",team.id,target!.id);
          set(false);choose(undefined);list.reload();return t("已复制到团队");
        })}>{t("确认复制到 {0}",team.name)}</button>
      </section>}
    </div>}
    <Status {...edit}/><Status {...list}/>
    {list.data&&<input type="search" aria-label={t("搜索空间卡片")} placeholder={t("搜索空间卡片")} value={q} onChange={e=>{filter(e.target.value);more(50);}}/>}
    {results&&!results.length&&<p className="mg-dim">{t("未找到卡片")}</p>}
    {results?.slice(0,limit).map(c=><div className="mg-entry" key={c.id}>
      <h4>{c.title}</h4>{c.summary&&<p>{c.summary}</p>}
      <div className="mg-between"><small>{c.owner_name}</small>
        {write&&c.source!=="owner"&&(permitted(team)||c.owner_id===account.device?.account)&&
          <button disabled={edit.busy} onClick={()=>ask(c)}>{t("移出团队")}</button>}
      </div>
    </div>)}
    {results&&results.length>limit&&<button onClick={()=>more(limit+50)}>{t("更多")}</button>}
    {remove&&<Confirm title={t("将此卡片移出团队？")} close={()=>ask(undefined)} confirm={()=>{
      ask(undefined);void edit.run(async call=>{await call({action:"withdrawCard",id:team.id,target:remove.id,confirmed:true});list.reload();return t("已移出团队");});
    }}><p>{remove.title}</p></Confirm>}
  </>;
}
export type CanvasRow={id:string;title:string;node_count:number;permission:string;team_id:string;updated_at:string};
function ViewCanvas({id}:{id:string}){
  const snapshot=useRemote<{canvas:{title:string};nodes:{id:string;title:string;content?:string;x:number;y:number}[];edges:{source:string;target:string}[]}>({action:"canvas",id});
  const c=snapshot.data;
  return <div className="mg-stack">
    <Status {...snapshot}/>
    {c&&<>
      <div className="mg-canvas"><Geometry kind="canvas" title={c.canvas.title} preview={{nodes:c.nodes,edges:c.edges,count:c.nodes.length}}/></div>
      {c.nodes.length?c.nodes.map(n=><details key={n.id}><summary>{n.title||t("无标题")}</summary><p className="mg-pre">{n.content}</p></details>):<p>{t("空白画布")}</p>}
    </>}
  </div>;
}
function Canvases({team,list}:TeamProps&{list:ReturnType<typeof useCanvases>}){
  const edit=useSubmit();
  const [q,filter]=useState(""),[limit,more]=useState(50);
  const results=list.data?.canvases.filter(c=>c.title.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()));
  const [current,show]=useState(""),[name,type]=useState(""),[creating,create]=useState(false);
  return <>
    {team.role!=="viewer"&&team.type==="organization"&&!team.shared_personal&&
      (creating?<form className="mg-card" onSubmit={e=>{e.preventDefault();if(!name.trim())return;void edit.run(async call=>{
        const v=await call<{project_id:string}>({action:"newTeamCanvas",body:{team_id:team.id,title:name.trim()}});
        create(false);type("");filter("");more(50);list.reload();show(v.project_id);return t("团队画布已创建");
      });}}>
        <label>{t("画布名称")}<input required value={name} maxLength={200} onChange={e=>type(e.target.value)} disabled={edit.busy}/></label>
        <div className="mg-row"><button type="submit" disabled={edit.busy||!name.trim()} className="mg-primary">{t("创建")}</button>
          <button type="button" disabled={edit.busy} onClick={()=>create(false)}>{t("取消")}</button></div>
      </form>:<div><button onClick={()=>create(true)}><FolderPlus size={16}/>{t("新建团队画布")}</button></div>)}
    <Status {...edit}/><Status {...list}/>
    {list.data&&<input type="search" aria-label={t("搜索空间画布")} placeholder={t("搜索空间画布")} value={q}
      onChange={event=>{filter(event.target.value);more(50);}}/>}
    {results&&!results.length&&<p>{t(q.trim()?"未找到画布":"暂无画布")}</p>}
    {results?.slice(0,limit).map(c=><div className="mg-entry" key={c.id}>
      <div className="mg-between"><div><h4>{c.title}</h4><small>{t("{0} 个节点",c.node_count)}</small></div>
        <button aria-expanded={current===c.id} onClick={()=>show(current===c.id?"":c.id)}>{t(current===c.id?"收起":"预览")}</button></div>
      {current===c.id&&<ViewCanvas id={c.id}/>}
    </div>)}
    {results&&results.length>limit&&<button onClick={()=>more(limit+50)}>{t("更多")}</button>}
  </>;
}
const tabs={members:"成员",cards:"知识库",canvases:"画布"};
export function TeamView({team,reload}:TeamProps){
  const members=useMembers(team.id),cards=useCards(team),canvases=useCanvases(team.id);
  const metric=(count?:number,error?:string)=>count??(error?"—":"…");
  const personal=team.type==="personal";
  const [tab,select]=useState<keyof typeof tabs>("members"),[editing,edit]=useState(false),[confirm,ask]=useState(false);
  const [typed,type]=useState("");
  const submit=useSubmit(),m=useManager();
  const organization=team.type==="organization"&&!team.shared_personal;
  return <>
    {editing?<EditTeam team={team} done={id=>{edit(false);if(id)reload();}}/>:<div className="mg-team">
      <div className="mg-between"><h3><UsersRound size={18}/>{team.name}</h3>
        {organization&&permitted(team)&&<button onClick={()=>edit(true)}><Pencil size={14}/>{t("编辑团队")}</button>}
      </div>
      {team.description&&<p>{team.description}</p>}
      <small>{t(roles[team.role])}</small>
      <div className="mg-space-counts" role="status">
        <span>{t("成员")} <strong>{metric(members.data?.members.length,members.error)}</strong></span>
        <span>{t(personal?"个人卡片":"团队知识")} <strong>{personal&&!m.account.workspaceAccess?"—":metric(cards.data?.length,cards.error)}</strong></span>
        <span>{t("画布")} <strong>{metric(canvases.data?.canvases.length,canvases.error)}</strong></span>
      </div>
    </div>}
    <Tabs labels={personal?{...tabs,cards:"个人卡片"}:tabs} value={tab} change={select} disabled={editing}/>
    <div className="mg-stack" hidden={tab!=="members"}>{tab==="members"&&<Members team={team} list={members} reload={reload}/>}</div>
    {tab==="cards"&&(personal?<PersonalCards team={team} list={cards} reload={reload}/>:<TeamKnowledge team={team} list={cards} reload={reload}/>)}
    {tab==="canvases"&&<Canvases team={team} list={canvases} reload={reload}/>}
    {organization&&team.role==="owner"&&tab==="members"&&!editing&&<details>
      <summary>{t("高级管理")}</summary>
      <div><button type="button" className="mg-danger" disabled={submit.busy} onClick={()=>{ask(true);type("");}}>{t("解散团队")}</button></div>
      <Status {...submit}/>
    </details>}
    {confirm&&<Confirm title={t("解散后无法恢复团队")} action="解散团队" disabled={typed!==team.name} close={()=>ask(false)}
      confirm={()=>{ask(false);void submit.run(async call=>{await call({action:"disband",id:team.id,confirmed:true});m.refresh();m.close();});}}>
      <p>{t("团队成员将失去访问权，团队画布与团队资源将删除。个人原卡保留。")}</p>
      <label>{t("输入团队名「{0}」确认",team.name)}<input value={typed} autoComplete="off" onChange={e=>type(e.target.value)}/></label>
    </Confirm>}
  </>;
}
export default function Teams({route}:{route:Location}){
  const list=useRemote<Spaces>("workspaces"),m=useManager();
  const [creating,set]=useState(false),[id,select]=useState(route.id);
  const items=list.data?.workspaces;
  const chosen=items?.find(w=>route.page==="personal"?w.type==="personal":w.id===id);
  const reload=()=>{list.reload();m.refresh();};
  return <>
    <Status {...list}/>
    {route.page!=="personal"&&!creating&&<div className="mg-between">
      <button type="button" onClick={()=>{if(id)select(undefined);list.reload();}} disabled={list.busy}>{t(id?"全部团队":"刷新团队")}</button>
      {!id&&<button className="mg-primary" type="button" onClick={()=>set(true)}><Plus size={16}/>{t("新建团队")}</button>}
    </div>}
    {creating?<EditTeam done={id=>{set(false);if(id){select(id);reload();}}}/>:chosen?
      <TeamView key={chosen.id} team={chosen} reload={reload}/>:items&&(
        id||route.page==="personal"?(!list.busy&&<p>{t("未找到可访问的空间，请刷新列表。")}</p>):<>
          {!items.some(w=>w.type==="organization")&&<p className="mg-note">{t("暂未加入团队")}</p>}
          {items.filter(w=>w.type==="organization").map(team=><div className="mg-entry" key={team.id}>
            <div className="mg-between">
              <div><h4>{team.name}</h4><small>{t(roles[team.role])} · {t("{0} 位成员",team.member_count)}</small></div>
              <button onClick={()=>select(team.id)}>{t(permitted(team)?"管理团队":"查看团队")}<ArrowRight size={15}/></button>
            </div>
          </div>)}
        </>
      )}
  </>;
}
