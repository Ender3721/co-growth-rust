import {api,post} from "../api";
import {t} from "../i18n";
import {nativePlatform} from "../nativeFiles";
import type {Progress,ProgressStore} from "../features/guide-tasks";

type Protocol={capability:string;input:string;output:string;version:number};
export type Implementation={
  id:string;name:string;scope:string;task:string;entry:string;layer:"base"|"extension"|"core";
  owns:string;fallback:string;location:"local"|"cloud"|"external";outbound:string[];verify:string;
  offers:Protocol[];areas:string[]
};
export type Slot={id:string;name:string;consumer:string;protocol:Protocol;min:number;max:number;defaults:string[]};
export type Missing={slot:string;required:boolean;consumer:string;alternatives:string[]};
export const phaseNames={absent:"未加入",disabled:"本机已关闭",blocked:"缺少必需能力",standby:"待接入",running:"已启用"};
type Phase=keyof typeof phaseNames;
export type Runtime={
  appVersion:string;
  localDirectories?:boolean;
  phases:Record<string,Phase>;
  diagram:import("../features/module-map").Diagram;
  catalog:{modules:Record<string,Implementation>;slots:Record<string,Slot>};
  revision:number;device:{installed:Record<string,boolean>;links:Record<string,string[]>};
  undo:boolean;
  report:{active:string[];gaps:Missing[];bound:Record<string,string[]>};
  enabled:string[];network:string[];hideOffline:boolean;offline?:boolean
};
export type Change={op:"enable"|"disable"|"uninstall"|"install";id:string}
  |{op:"connect"|"disconnect";slot:string;id:string}
  |{op:"defaults"}|{undo:"device"};
export type Impact={token:string;stopIO:boolean;outbound:boolean;provider?:string|null;
  impact:{changes:{stopped:string[];resumed:string[];changed:string[]};gaps:Missing[];transitions:{id:string;from:Phase;to:Phase}[]}};
const base=(space:string)=>"/spaces/"+encodeURIComponent(space);

export function runtimeRepo() {
  const route="/runtime";
  return {
    read:()=>api<Runtime>(route),
    visibility:(hideOffline:boolean)=>post<{hideOffline:boolean}>(route+"/visibility",{hideOffline}),
    preview:(revision:Runtime["revision"],operation:Change)=>post<Impact>(route,{revision,operation}),
    apply:(revision:Runtime["revision"],operation:Change,confirm:string,stopIo:boolean,outbound:boolean)=>
      post<Runtime>(route,{revision,operation,confirm,stopIo,outbound})
  };
}
export function tasks(space:string,canvas:string):ProgressStore{
  const path=base(space)+"/guide/"+encodeURIComponent(canvas);
  return {read:signal=>api<Progress>(path,{signal}),write:async(_,change)=>{
    await api(path,{method:"PUT",body:JSON.stringify(change)});
  }};
}
export const layers={core:"常驻内核",base:"基础模块",extension:"进阶模块"};
export const mobileModel=(id:string)=>id==="ai.local"&&(nativePlatform==="Android"||nativePlatform==="iOS");
export function locationLabel(r:Runtime,mod:Implementation){
  return mod.location==="external"?t("外部服务"):mod.location==="cloud"?t("云端"):
    r.network.includes(mod.id)||mod.id==="device.login"?t("需联网"):t("本机");
}
export function phase(r:Runtime,id:string){
  const tag=r.offline&&r.network.includes(id)&&r.device.installed[id];
  const phase=r.phases[id];
  if(mobileModel(id)&&phase==="running")return t("已接入 · 未附带模型");
  return tag&&phase==="running"?t("离线"):tag?t("离线")+" · "+t(phaseNames[phase]):t(phaseNames[phase]);
}
export type Apply=(operation:Change)=>void;
