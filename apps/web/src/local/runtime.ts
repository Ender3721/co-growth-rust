import {api,post} from "../api";
import type {Progress,ProgressStore} from "../features/guide-tasks";

type Protocol={capability:string;input:string;output:string;version:number};
export type Implementation={
  id:string;name:string;scope:string;task:string;entry:string;layer:"base"|"extension"|"core";
  owns:string;fallback:string;location:"local"|"cloud";outbound:string[];verify:string;
  spaceOption:boolean;offers:Protocol[];areas:string[]
};
export type Slot={id:string;name:string;consumer:string;protocol:Protocol;min:number;max:number;defaults:string[]};
export type Missing={slot:string;required:boolean;consumer:string;alternatives:string[]};
export type Runtime={
  diagram:import("../features/module-map").Diagram;
  catalog:{modules:Record<string,Implementation>;slots:Record<string,Slot>};
  revision:[number,number];device:{installed:Record<string,boolean>;links:Record<string,string[]>};
  space:{disabled:string[]};undo:boolean;undoSpace:boolean;
  report:{active:string[];gaps:Missing[];bound:Record<string,string[]>};
  enabled:string[]
};
export type Change={op:"enable"|"disable"|"uninstall"|"install";id:string}
  |{op:"feature";id:string;enabled:boolean}
  |{op:"connect"|"disconnect";slot:string;id:string}
  |{op:"defaults"}|{undo:"device"|"space"};
export type Impact={token:string;device:boolean;stopIO:boolean;outbound:boolean;
  impact:{space:string;name:string;changes:{stopped:string[];resumed:string[];changed:string[]};gaps:Missing[]}[]};
const base=(space:string)=>"/spaces/"+encodeURIComponent(space);

export function runtimeRepo(scope:string) {
  const route=base(scope)+"/runtime";
  return {
    read:()=>api<Runtime>(route),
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
export function compatible(m:Implementation,slot:Slot) {
  const s=slot.protocol;
  return m.id!==slot.consumer&&m.offers.some(p=>p.capability===s.capability&&p.input===s.input&&p.output===s.output&&p.version===s.version);
}
export const layers={core:"常驻内核",base:"基础模块",extension:"进阶模块"};
export function phase(r:Runtime,id:string) {
  if(!(id in r.device.installed))return "未加入";
  if(!r.device.installed[id])return "本机已关闭";
  if(r.space.disabled.includes(id))return "当前空间已关闭";
  if(!r.report.active.includes(id))return "缺少必需能力";
  if(!r.enabled.includes(id))return "待接线";
  const inputs=Object.values(r.catalog.slots).filter(s=>compatible(r.catalog.modules[id],s));
  return inputs.length&&!inputs.some(s=>r.report.bound[s.id]?.includes(id))?"待接线":"已启用";
}
export type Apply=(operation:Change)=>void;
