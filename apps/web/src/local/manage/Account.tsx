import {useEffect,useRef,useState,type FormEvent} from "react";
import {Check,ChevronRight,KeyRound,Monitor,TriangleAlert} from "lucide-react";
import {viewKeyChangeSchema,viewKeyStateSchema} from "@co-growth/contracts/settings";
import {t,intlLocale} from "../../i18n";
import {Confirm,ManageButton,Status,useDraft} from "./controls";
import {useManager,useRemote,useSubmit,type DeviceInfo,type Location} from "./service";

type Me={user:{id:string;display_name:string;email:string;email_verification_enabled:boolean}};
const time=(value:number)=>new Date(value).toLocaleString(intlLocale(),{dateStyle:"medium",timeStyle:"short"});
const value=(form:HTMLFormElement,key:string)=>(form.elements.namedItem(key)as HTMLInputElement).value;
function Permissions({device,after}:{device:DeviceInfo;after:()=>void}){
  const {account,refresh}=useManager(),edit=useSubmit();
  const here=device.id===account.device?.id;
  const [online,enable]=useState(!!device.online),[space,grant]=useState(!!device.workspace);
  const [confirm,ask]=useState(false);
  const changed=online!==!!device.online||online&&space!==!!device.workspace;
  useDraft(changed);
  function submit(){
    void edit.run(async call=>{
      const next=await call<DeviceInfo>({action:here?"allowAccess":"deviceAccess",id:device.id,
        body:{allow:online,workspace:online&&space&&device.personal},confirmed:true});
      if(next.id!==device.id||!!next.online!==online||!!next.workspace!==!!(online&&space&&device.personal))throw Error(t("授权未生效，请重新读取。"));
      if(here)await account.checkOnline(true);
      refresh();after();
      return t("已更新设备权限");
    });
  }
  return <div className="mg-stack">
    <div><h3><Monitor size={18}/>{device.platform} · {device.id.slice(-6).toUpperCase()}{here&&<small>{t("本机")}</small>}</h3>
      <small>{t("离线授权至 {0}",time(device.until))}</small></div>
    <label className="mg-check"><input type="checkbox" checked={online} disabled={edit.busy} onChange={e=>{enable(e.target.checked);if(!e.target.checked)grant(false);edit.clear();}}/>
      <span>{t("允许使用联网功能")}<br/><small>{t("好友、知我问答、痕迹广场和回收空间。关闭后不影响原有的个人空间同步。")}</small></span></label>
    {device.personal?<label className="mg-check"><input type="checkbox" checked={online&&space} disabled={!online||edit.busy} onChange={e=>{grant(e.target.checked);edit.clear();}}/>
      <span>{t("允许操作个人空间")}<br/><small>{t("可以管理个人计划、分享卡片、同步学习进度、选择提问资料、修改头像和彻底删除回收内容。")}</small></span></label>:
      <p className="mg-note">{t("此登录未开通个人空间同步。若要同步，请退出后重新登录并选择同步个人空间。")}</p>}
    <Status {...edit}/>
    <div className="mg-between">
      <button className="mg-primary" type="button" disabled={edit.busy||!changed} onClick={submit}>{t("保存权限")}</button>
      {!here&&<button type="button" className="mg-danger" disabled={edit.busy} onClick={()=>ask(true)}>{t("撤销设备")}</button>}
    </div>
    {confirm&&<Confirm title={t("撤销这台设备的登录？")} action="撤销设备" disabled={edit.busy} close={()=>ask(false)}
      confirm={()=>{ask(false);void edit.run(async call=>{
        await call({action:"forgetDevice",id:device.id,confirmed:true});
        after();refresh();
      });}}>
      <p>{device.platform} · {device.id.slice(-6).toUpperCase()}</p>
      <p>{t("下次联网时生效。已保存在那台设备上的文件不会被删除。")}</p>
    </Confirm>}
  </div>;
}
function PermissionPanel({id,after}:{id?:string;after?:()=>void}){
  const data=useRemote<DeviceInfo>(id?{action:"device",id}:"myAccess");
  return <><Status {...data}/>{data.data&&<Permissions key={data.data.id+"-"+data.data.online+"-"+data.data.workspace}
    device={data.data} after={()=>{if(after)after();else data.reload();}}/>}</>;
}
function DeviceList(){
  const {account}=useManager();
  const list=useRemote<DeviceInfo[]>("devices");
  const [chosen,select]=useState<string>();
  if(chosen)return <><div><button type="button" onClick={()=>select(undefined)}>{t("返回设备列表")}</button></div>
    <PermissionPanel id={chosen} after={()=>{select(undefined);list.reload();}}/></>;
  return <>
    <Status {...list}/>
    <div className="mg-between"><strong>{t("已授权 {0} 台设备",list.data?.length??0)}</strong><button onClick={list.reload} disabled={list.busy}>{t("刷新")}</button></div>
    {list.data?.map(d=><article className="mg-entry" key={d.id}>
      <div className="mg-between"><h3><Monitor size={18}/>{d.platform} · {d.id.slice(-6).toUpperCase()}{d.id===account.device?.id&&<small>{t("本机")}</small>}</h3>
        <button type="button" onClick={()=>select(d.id)}>{t("管理权限")}<ChevronRight size={15}/></button>
      </div>
      <span>{t(d.personal?"同步个人空间":"仅登录")} · {t(d.online?"允许联网功能":"未开启联网功能")}</span>
      <small>{d.lastSeen?t("最近连接 {0}",time(d.lastSeen)):t("授权时间 {0}",time(d.approved))}</small>
    </article>)}
  </>;
}
function Identity({user}:{user:Me["user"]}){
  const [name,type]=useState(user.display_name),[saved,set]=useState(user.display_name);
  const edit=useSubmit(),{refresh,account}=useManager();
  const changed=!!name.trim()&&name.trim()!==saved;
  useDraft(changed);
  return <form className="mg-stack" onSubmit={e=>{
    e.preventDefault();if(!changed)return;
    void edit.run(async call=>{
      const next=await call<Me>({action:"rename",body:{display_name:name.trim()}});
      if(next.user.id!==user.id||next.user.display_name!==name.trim())throw Error(t("保存未生效，请重试。"));
      account.updateName(user.id,next.user.display_name);
      type(next.user.display_name);set(next.user.display_name);refresh();return t("昵称已保存");
    });
  }}>
    <p>{user.email}</p><label>{t("昵称")}<input required value={name} disabled={edit.busy} maxLength={120} onChange={e=>{type(e.target.value);edit.clear();}}/></label>
    <Status {...edit}/>
    <div className="mg-row"><button type="submit" className="mg-primary" disabled={edit.busy||!changed}>{t("保存昵称")}</button>
      <ManageButton to="password">{t("修改密码")}</ManageButton></div>
  </form>;
}
function Password({user}:{user:Me["user"]}){
  const {account,close}=useManager(),submit=useSubmit();
  const [wait,set]=useState(0);
  const [message,tell]=useState("");
  useEffect(()=>{if(wait){const timer=setTimeout(()=>set(wait-1),1000);return()=>clearTimeout(timer);}},[wait]);
  function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const form=e.currentTarget,needsCode=user.email_verification_enabled;
    const password=value(form,"next"),current_password=value(form,"prior");
    if(password!==value(form,"again")){tell(t("两次输入的新密码不一致。"));return;}
    if(!/[0-9]/.test(password)||!/[a-zA-Z]/.test(password)){tell(t("新密码需包含字母和数字。"));return;}
    tell("");
    void submit.run(async call=>{
      await call({action:"changePassword",body:{current_password,password,...(needsCode?{code:value(form,"code").trim()}:{})},confirmed:true});
      form.reset();close();await account.endSession();
    });
  }
  return <form onSubmit={save} className="mg-stack">
    <p>{user.email}</p>
    <label>{t("当前密码")}<input type="password" required maxLength={128} name="prior" autoComplete="current-password"/></label>
    <label>{t("新密码")}<input type="password" required minLength={8} maxLength={128} name="next" autoComplete="new-password" placeholder={t("至少 8 位，包含字母和数字")}/></label>
    <label>{t("确认新密码")}<input type="password" required minLength={8} maxLength={128} name="again" autoComplete="new-password"/></label>
    {user.email_verification_enabled&&<div className="mg-row"><label className="mg-grow">{t("邮箱验证码")}<input name="code" autoComplete="one-time-code" required pattern="[0-9]{6}" maxLength={6} inputMode="numeric"/></label>
      <button type="button" disabled={submit.busy||!!wait} onClick={()=>void submit.run(async call=>{
        await call({action:"passwordCode",body:{email:user.email}});set(60);return t("请到当前邮箱查收验证码。");
      })}>{wait?t("{0} 秒后重发",wait):t("发送验证码")}</button></div>}
    <div className="mg-note">{t("修改后所有设备和智能体连接都需重新登录或授权。")}</div>
    {message&&<p role="alert">{message}</p>}<Status {...submit}/>
    <div><button type="submit" className="mg-primary" disabled={submit.busy||account.syncing||account.busy}>{t("修改密码并退出")}</button></div>
  </form>;
}
function DeleteAccount({user}:{user:Me["user"]}){
  const {account,close}=useManager(),submit=useSubmit();
  const [challenge,set]=useState<{token:string;at:number;expires:number}>();
  const [time,update]=useState(Date.now);
  const [checked,agree]=useState(false);
  const remain=challenge?Math.max(0,Math.ceil((challenge.at-time)/1000)):0;
  useEffect(()=>{
    if(!challenge)return;
    const timer=setInterval(()=>{const now=Date.now();update(now);if(now>challenge.expires){set(undefined);agree(false);}},250);
    return ()=>clearInterval(timer);
  },[challenge]);
  return <>
    <h3 className="mg-danger"><TriangleAlert size={18}/>{t("注销后无法恢复云端账号")}</h3>
    <p>{user.email}</p>
    <p>{t("账号、云端个人资料和授权连接将被删除。本机已有文件和他人取得的副本不会被收回。只想换账号请用「退出登录」。")}</p>
    {challenge?<form className="mg-stack" onSubmit={e=>{
      e.preventDefault();
      if(remain||!checked||Date.now()>challenge.expires)return;
      const current_password=value(e.currentTarget,"password");
      void submit.run(async call=>{
        await call({action:"deleteAccount",confirmed:true,body:{confirmation_token:challenge.token,current_password,confirmation:"DELETE_ACCOUNT"}});
        close();await account.endSession();
      });
    }}>
      <label>{t("再次输入账号密码")}<input type="password" required name="password" autoComplete="current-password" maxLength={128}/></label>
      <label className="mg-check"><input type="checkbox" checked={checked} onChange={e=>agree(e.target.checked)}/>{t("我已备份需要的内容，确认永久注销当前账号。")}</label>
      <div className="mg-between"><button type="button" onClick={close}>{t("取消")}</button>
        <button type="submit" className="mg-danger" disabled={!checked||remain>0||submit.busy||account.busy||account.syncing}>
          {remain?t("请等待 {0} 秒",remain):t("永久注销账号")}</button></div>
    </form>:<div className="mg-between"><button type="button" onClick={close}>{t("取消")}</button>
      <button type="button" className="mg-danger" disabled={submit.busy} onClick={()=>void submit.run(async call=>{
        const info=await call<{confirmation_token:string;wait_seconds:number;expires_in_seconds:number}>({action:"requestDeletion",body:{}});
        const now=Date.now();update(now);set({token:info.confirmation_token,at:now+info.wait_seconds*1000,expires:now+info.expires_in_seconds*1000});
      })}>{t("继续注销")}</button></div>}
    <Status {...submit}/>
  </>;
}
function ViewKey(){
  const state=useRemote<unknown>("viewKey"),submit=useSubmit(),form=useRef<HTMLFormElement>(null);
  const parsed=viewKeyStateSchema.safeParse(state.data),configured=parsed.data?.configured;
  return <>
    <Status {...state}/>
    <p>{t("每次查看强锁卡片时都要输入此密钥。请单独妥善保存，不要使用账号密码。")}</p>
    {configured!==undefined?<form className="mg-stack" ref={form} onSubmit={e=>{
      e.preventDefault();const el=e.currentTarget;
      void submit.run(async call=>{
        const change=viewKeyChangeSchema.safeParse({next:value(el,"next"),...(configured?{current:value(el,"current")}:{})});
        if(!change.success)throw Error(t("密钥至少 8 位，需包含字母和数字。"));
        if(change.data.next!==value(el,"again"))throw Error(t("两次输入的密钥不一致。"));
        const saved=viewKeyStateSchema.parse(await call({action:"setViewKey",body:change.data}));
        if(!saved.configured)throw Error(t("保存未生效，请重试。"));
        form.current?.reset();state.reload();return t("查看密钥已保存");
      });
    }}>
      {configured&&<label>{t("原查看密钥")}<input type="password" required name="current" autoComplete="off" maxLength={128}/></label>}
      <label>{t("新查看密钥")}<input type="password" name="next" required minLength={8} maxLength={128} autoComplete="new-password" placeholder={t("至少 8 位，包含字母和数字")}/></label>
      <label>{t("重复新密钥")}<input type="password" name="again" required maxLength={128} autoComplete="new-password"/></label>
      <Status {...submit}/>
      <div><button type="submit" className="mg-primary" disabled={submit.busy||state.busy}>{t(configured?"更新查看密钥":"设置查看密钥")}</button></div>
    </form>:state.data!=null&&<p role="alert">{t("请重新读取后再修改。")}</p>}
  </>;
}
export default function Account({route}:{route:Location}){
  const me=useRemote<Me>(["identity","password","deletion"].includes(route.page)?"account":null);
  if(route.page==="key")return <ViewKey/>;
  if(route.page==="devices")return <DeviceList/>;
  if(route.page==="access")return <PermissionPanel/>;
  return <>
    <Status {...me}/>
    {me.data&&(route.page==="identity"?<Identity user={me.data.user}/>:route.page==="password"?<Password user={me.data.user}/>:<DeleteAccount user={me.data.user}/>)}
  </>;
}
