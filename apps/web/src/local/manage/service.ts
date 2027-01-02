import {createContext,useCallback,useContext,useEffect,useRef,useState} from "react";
import {post} from "../../api";
import {t} from "../../i18n";
import type {AccountControls} from "../useAccount";
import {failure} from "../repository";
import type {ProjectSummary} from "@co-growth/contracts/graph";

export const titles={
  access:"本机联网权限",devices:"已授权设备",password:"通过邮箱修改密码",identity:"账号信息",deletion:"注销账号",key:"卡片查看密钥",
  delivery:"好友分享",gem:"个性宝石",background:"个人背景卡",contact:"联系我们与隐私政策",feedback:"反馈",usage:"账号用量明细",
  preferences:"提问偏好与提示词",sources:"按入口设置资料与提示词",schedule:"协作记录",providers:"账号模型连接",keys:"平台 API 密钥",agents:"智能体协作",
  teams:"团队空间",team:"管理团队",personal:"个人空间",privacy:"卡片隐私",share:"分享卡片",read:"查看强锁卡片",
  reviews:"模型评价广场",reverse:"文件逆 RAG",universe:"语义宇宙",developer:"开发者选项",management:"管理者选项"
} as const;
export type Page=keyof typeof titles;
export type Location={page:Page;id?:string;item?:ProjectSummary;mode?:string;delivery?:{title:string;message:string;index:number;size?:number|null}};
export type Navigate=(next:Page|Location)=>void;
export type Manager={
  account:AccountControls;open:Navigate;close:()=>void;refresh:()=>void;revision:number;
  unlocked:boolean;dirty:(value:boolean)=>void;
};
export const Management=createContext<Manager|null>(null);
export function useManager(){
  const m=useContext(Management);
  if(!m)throw Error("Missing local account boundary");
  return m;
}

const labels:Record<string,string>={
  desktop_panels_unavailable:"无法加载此版本的管理面板，请检查版本更新后重试。",
  device_account_login_required:"此设备沿用旧版的受限授权。请在本地版重新登录一次，以后使用账号设置无需再次验证。",
  device_online_required:"请先开启本机联网功能。",device_workspace_required:"请先允许当前设备操作个人空间。",
  password_reset_unavailable:"此环境暂时无法使用邮箱验证码，请稍后重试。",
  workspace_required:"请先允许当前设备操作个人空间。",
  forbidden:"当前账号无权执行这项操作。",not_found:"内容不存在或已被移除。",conflict:"内容已更新，请刷新后再试。",
  rate_limited:"请求频繁，请稍后再试。",invalid_request:"请检查输入的内容。",too_large:"内容过大，请缩小后重试。",
  invalid_credentials:"账号密码不正确，请重试。",password_reset_code_required:"请输入邮件中的验证码。",
  invalid_reset_code:"验证码不正确或已失效。",password_reset_invalid:"验证码不正确或已失效。",
  account_deletion_wait:"请等倒计时结束。",account_deletion_expired:"确认已过期，请重新开始。",
  privacy_key_invalid:"查看密钥不正确。",privacy_key_unset:"请先设置卡片查看密钥。",privacy_key_limited:"尝试次数过多，请稍后再试。",
  privacy_key_linked:"这张卡片仍在使用中，仅未共享、未关联、无附件的个人文字知识卡可加强锁。",
  card_not_found_or_not_in_trash:"这张卡片已恢复或彻底删除，请刷新回收空间。",
  recycle_restore_conflict:"恢复失败，已有相同来源或标识。回收内容仍保留，请处理冲突后重试。",
  card_privacy_conflict:"另一端已更新，请同步后再试。",card_not_found:"找不到卡片，请同步后再试。",
  member_account_not_found:"未找到这个邮箱对应的账号。",team_not_found_or_forbidden:"团队不存在或权限已改变。",team_seat_limit_exceeded:"团队成员已达上限。",
  team_owner_cannot_leave:"请先转让团队所有权。",workspace_owner_role_fixed:"负责人不能直接更改自己的角色。",card_privacy_locked:"卡片已锁定，请核对隐私状态。",
  workspace_not_found:"无法访问这个空间。",workspace_access_denied:"没有这个空间的操作权限。",
  workspace_member_not_found:"未找到成员，请核对邮箱。",workspace_owner_protected:"请先转让团队所有权。",
  workspace_admin_owner_only:"只有负责人可以调整管理员。",workspace_member_limit:"团队成员已达上限。",
  workspace_forbidden:"你在这个团队的权限已改变，请重新打开团队。",user_not_found:"没有找到此账号，请核对邮箱。",
  personal_workspace_cannot_delete:"个人空间不能删除。",trace_source_changed:"分享内容已更新，请重新预览。",
  storage_quota_exceeded:"云端剩余空间不足。",ai_vault_unavailable:"账号暂时无法保存模型密钥。",
  ai_connection_unavailable:"暂时无法连接模型，请核对地址和模型标识。",ai_connection_not_found:"模型连接已移除。",
  ai_connection_base_url_invalid:"请填写受支持的 HTTPS 接口地址。",ai_connection_model_rejected:"服务商拒绝了模型请求，请核对模型 ID 和权限。",
  ai_connection_auth_rejected:"服务商未接受这把密钥，请重新输入。",ai_connection_credit_required:"服务商余额不足。",ai_connection_rate_limited:"模型请求过于频繁，请稍后重试。",
  ai_connection_timeout:"模型验证超时，请检查服务商状态。",ai_connection_unreachable:"无法连接模型服务。",ai_connection_empty_reply:"模型未返回可用内容。",
  api_key_limit_reached:"同时有效的连接已达上限，请先撤销不用的连接。",agent_connection_inactive:"连接未启用或已失效。",agent_canvas_scope_denied:"请在绑定的画布内管理该连接。",
  card_version_conflict:"另一端已更新这张卡片。请先保留修改，再重新打开。",invalid_answers:"问卷内容已变化，请重新读取。",
  card_local_changed:"账号已加锁，本机有新修改。请同步后核对冲突副本。",privacy_key_large:"卡片内容过大，暂时不能开启强锁。",
  trace_preview_changed:"内容已更新，请刷新预览。",trace_post_exists:"分享已变化，请刷新预览后重试。",
  trace_card_type_unavailable:"这种卡片暂不支持公开分享。",trace_publish_limit:"公开分享已达上限。",
  friend_file_large:"附件超过本机单次接收的 32 MB 上限。",friend_message_unavailable:"消息或附件已不可用。",
  settings_conflict:"另一个设备已修改这项设置。请重新读取后再编辑。"
};
export type Operation={
  action:string;id?:string;target?:string;query?:Record<string,string>;
  body?:unknown;confirmed?:boolean;
};
type Response<T>={ok:true;data:T}|{ok:false;code:string};
export type Send=<T>(op:Operation)=>Promise<T>;
export function useSend(){
  const m=useManager();
  const ref=useRef(m);ref.current=m;
  return useCallback(async<T,>(op:Operation,signal:AbortSignal)=>{
    const {account}=ref.current;
    signal.throwIfAborted();
    if(account.offline||!account.device)throw Error(t("已离线，联网后可以继续。"));
    const response=await post<Response<T>>("/online/manage",op,{signal}).catch(e=>{
      if(!signal.aborted&&(e as {status?:number}).status===401)account.onlineError(e);
      throw e;
    });
    signal.throwIfAborted();
    if(!response.ok){
      if(["workspace_required","device_online_required","device_workspace_required"].includes(response.code))void account.checkOnline();
      throw Error(t(labels[response.code]||"未能完成操作，请检查权限和输入后重试。"));
    }
    return response.data;
  },[]);
}

// Reads may be retried explicitly. Never automatically replay a mutation.
export function useRemote<T>(input:Operation|string|null){
  const send=useSend();
  const key=JSON.stringify(typeof input==="string"?{action:input}:input);
  const [seq,request]=useState(0);
  const [result,set]=useState<{key:string;data:T}>();
  const [busy,wait]=useState(!!input);
  const [error,fail]=useState("");
  const reload=useCallback(()=>request(n=>n+1),[]);
  useEffect(()=>{
    fail("");
    if(key==="null"){wait(false);return;}
    wait(true);
    const abort=new AbortController();
    void send<T>(JSON.parse(key),abort.signal).then(data=>{if(!abort.signal.aborted)set({key,data});})
      .catch(e=>{if(!abort.signal.aborted)fail(failure(e));})
      .finally(()=>{if(!abort.signal.aborted)wait(false);});
    return ()=>abort.abort();
  },[key,seq,send]);
  return {data:result?.key===key?result.data:undefined,error,busy,reload};
}
export function useSubmit(){
  const send=useSend();
  const [busy,wait]=useState(false);
  const [error,fail]=useState(""),[message,tell]=useState("");
  const active=useRef<AbortController|null>(null);
  useEffect(()=>()=>{active.current?.abort();},[]);
  function clear(){fail("");tell("");}
  const run=async(fn:(call:Send,signal:AbortSignal)=>Promise<void|string>)=>{
    if(active.current)return;
    const task=active.current=new AbortController();
    clear();wait(true);
    try{
      const value=await fn(<T,>(op:Operation)=>send<T>(op,task.signal),task.signal);
      if(value&&!task.signal.aborted)tell(value);
    }catch(e){if(!task.signal.aborted)fail(failure(e));}
    finally{if(!task.signal.aborted){active.current=null;wait(false);}}
  };
  return {busy,error,message,run,clear};
}
export type Workspace={id:string;name:string;role:"owner"|"admin"|"editor"|"viewer";type:"personal"|"organization";
  member_count:number;description?:string;shared_personal?:boolean};
export type Spaces={workspaces:Workspace[]};
export type DeviceInfo={id:string;platform:string;personal:boolean;online?:boolean;workspace?:boolean;approved:number;lastSeen:number|null;until:number};
