import {useState} from "react";
import {createManagedAccount,managedAccountReceipt,staffChange,staffPage,staffQuery,type ManagedAccountReceipt,type StaffMember} from "@co-growth/contracts/trace-review";
import {t} from "../../i18n";
import {Confirm,Status,Tabs} from "./controls";
import {useRemote,useSubmit} from "./service";

function Credentials({mode}:{mode:"manager"|"test"|"password"}){
  const passwordOnly=mode==="password";
  const status=useRemote<{configured:boolean}>(passwordOnly?"coreStatus":null);
  const submit=useSubmit();
  const [key,rotate]=useState(()=>crypto.randomUUID()),[agree,consent]=useState(false);
  const [receipt,result]=useState<ManagedAccountReceipt>();
  if(receipt)return <section className="mg-card"><h3>{t("已创建账号")}</h3><p>{receipt.email}</p>
    {receipt.verification_required&&<p>{t("请由账号本人完成邮箱验证。")}</p>}
    <button onClick={()=>{result(undefined);rotate(crypto.randomUUID());}}>{t("继续创建")}</button></section>;
  return <form className="mg-card" autoComplete="off" onSubmit={e=>{
    e.preventDefault();
    if(!agree)return;
    const form=e.currentTarget,fields=new FormData(form);
    const password=String(fields.get("password"));
    const email=String(fields.get("email")||"").trim(),display_name=String(fields.get("name")||"").trim();
    void submit.run(async call=>{
      if(password!==fields.get("repeat"))throw Error(t("两次密码不一致。"));
      if(passwordOnly){
        await call({action:"corePassword",body:{password},confirmed:true});
        status.reload();
      }else{
        const input=createManagedAccount.safeParse({request_id:key,account_type:mode,email:email||undefined,display_name:display_name||undefined,password});
        if(!input.success)throw Error(t("请输入有效的账号信息和密码。"));
        const data=await call({action:"newStaff",body:input.data,confirmed:true});
        result(managedAccountReceipt.parse(data));
      }
      form.reset();consent(false);return t("已保存");
    });
  }}>
    <Status {...status}/>
    {passwordOnly?<p>{t(status.data?.configured?"正在修改现有核心管理密码。":"设置独立的核心管理密码。")}</p>:<>
      <label>{t("邮箱")}<input name="email" type="email" disabled={submit.busy} maxLength={254} required={mode==="manager"}
        placeholder={mode==="test"?t("留空自动生成测试邮箱"):undefined} onChange={()=>{rotate(crypto.randomUUID());consent(false);}}/></label>
      <label>{t("显示名称")}<input name="name" maxLength={80} disabled={submit.busy} onChange={()=>{rotate(crypto.randomUUID());consent(false);}}/></label>
    </>}
    <label>{t("新密码")}<input type="password" name="password" autoComplete="new-password" required minLength={8} maxLength={128}
      disabled={submit.busy} onChange={()=>{rotate(crypto.randomUUID());consent(false);}}/></label>
    <small>{t("至少 8 位，包含字母和数字。")}</small>
    <label>{t("再次输入密码")}<input type="password" name="repeat" disabled={submit.busy} autoComplete="new-password" required minLength={8} maxLength={128}/></label>
    <label className="mg-check"><input type="checkbox" checked={agree} disabled={submit.busy} onChange={e=>consent(e.target.checked)}/>
      {t(passwordOnly?"确认更新核心管理密码。":mode==="manager"?"已核对邮箱，确认创建有审核权限的账号。":"确认创建独立测试账号。")}</label>
    <Status {...submit}/>
    <button className="mg-primary" disabled={!agree||submit.busy||passwordOnly&&!status.data}>{t(passwordOnly?"保存密码":"创建账号")}</button>
  </form>;
}
function People(){
  const [account,filter]=useState(""),[text,set]=useState(""),[stack,pages]=useState<string[]>([]);
  const [target,ask]=useState<{person:StaffMember;role:"manager"|"developer"}>();
  const [error,warn]=useState("");
  const read=useRemote<unknown>({action:"staff",query:{...(account?{account}:{}),...(stack.length?{after:stack[stack.length-1]}:{})}});
  const list=staffPage.safeParse(read.data).data,submit=useSubmit();
  const label=(person:StaffMember,role:"manager"|"developer")=>role==="manager"
    ?t(person.manager?"撤销管理权限":"授予管理权限"):t(person.developer?"撤销开发者权限":"授予开发者权限");
  return <>
    <form className="mg-row" onSubmit={e=>{
      e.preventDefault();
      const input=staffQuery.safeParse({account:text.trim()||undefined});
      if(!input.success){warn(t("请输入完整邮箱或账号 ID。"));return;}
      warn("");pages([]);filter(input.data.account||"");read.reload();
    }}>
      <input className="mg-grow" type="search" value={text} maxLength={254} onChange={e=>set(e.target.value)}
        aria-label={t("按邮箱或账号 ID 查找")} placeholder={t("按邮箱或账号 ID 查找")}/>
      <button>{t("查找")}</button>
    </form>
    <Status error={error}/><Status {...read}/>
    {list&&!list.members.length&&<p>{t("没有找到此账号，请核对邮箱。")}</p>}
    {list?.members.map(person=><div className="mg-entry" key={person.id}>
      <b>{person.name}</b><small>{person.email}</small>
      {person.core?<p>{t("核心管理账号")}</p>:<div className="mg-row">
        {(["manager","developer"]as const).map(role=><button key={role} onClick={()=>{submit.clear();ask({person,role});}}>
          {label(person,role)}</button>)}
      </div>}
    </div>)}
    <div className="mg-row">{!!stack.length&&<button onClick={()=>pages(stack.slice(0,-1))}>{t("上一页")}</button>}
      {list?.next&&<button onClick={()=>pages([...stack,list.next!])}>{t("下一页")}</button>}</div>
    {target&&<Confirm title={label(target.person,target.role)} disabled={submit.busy} close={()=>ask(undefined)}
      confirm={()=>submit.run(async call=>{
        const {person,role}=target;
        await call({action:"assign",id:person.id,body:staffChange.parse({role,enabled:!person[role]}),confirmed:true});
        ask(undefined);read.reload();
      })}>
      <p>{target.person.name} · {target.person.email}</p><p>{t("权限修改立即生效。")}</p><Status {...submit}/>
    </Confirm>}
  </>;
}
export default function Staff({credentials}:{credentials:boolean}){
  const [tab,set]=useState<"staff"|"manager"|"test">("staff");
  if(credentials)return <Credentials mode="password"/>;
  return <>
    <Tabs value={tab} change={set} labels={{staff:"人员列表",manager:"创建管理账号",test:"创建测试账号"}}/>
    {tab==="staff"?<People/>:<Credentials key={tab} mode={tab}/>}
  </>;
}
