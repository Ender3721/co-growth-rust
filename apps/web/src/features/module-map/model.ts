export type {Pin} from "../canvas-surface";

export type Layer="core"|"base"|"extension";
export type Item={
  id:string;name:string;task:string;entry:string;role:string;scope:string;layer:Layer;
  x:number;y:number;actions:string[];managed:boolean;active:boolean;enabled:boolean
};
export type Reference={from:string;to:string;file:string;line:number;label:string;test:boolean;
  kind:"composition"|"code"|"build"|"display"|"access"};
export type Route={provider:string;consumer:string;label:string;active:boolean;port:string|null;required:boolean;evidence:Reference[]};
export type Socket={id:string;name:string;consumer:string;required:boolean;providers:string[];connectable:string[];needed:number;connected:string[];max:number;installed:boolean};
export type Diagram={nodes:Item[];links:Route[];ports:Socket[];unmatched:number};
export type Command={op:"connect"|"disconnect";slot:string;id:string};
export type BoardProps={
  diagram:Diagram;storage:string;overview?:boolean;focus?:string;locate?:number;include?:Set<string>;
  select:(id?:string)=>void;edit:(op:Command)=>void;
  status?:(item:Item)=>string|undefined;inspect?:(item:Item)=>void;
};
export const layers={core:"常驻内核",base:"基础模块",extension:"进阶模块"};
export const descriptions={
  core:"身份、权限和运行规则，始终保留",
  base:"完成所在功能的最小任务，可更换兼容实现",
  extension:"增加功能或自动化，可按需加入"
};
export const dimensions={width:222,height:112};
export const range={minWidth:158,minHeight:82,maxWidth:600,maxHeight:365};
export const isUI=(m?:Item)=>m?.role==="界面"||m?.role==="UI";
export const isObjects=(r:Route)=>r.evidence.some(e=>e.kind==="composition");
export const keyOf=(r:Route)=>JSON.stringify([r.provider,r.consumer,r.port]);
export const firstEvidence=(r:Route)=>r.evidence[0];
export const primary=(r:Route)=>!!r.port||r.evidence.some(e=>e.kind==="composition"||e.kind==="access"||e.kind==="display");
export function description(r:Route){
  return r.port?(r.required?"此功能必需":"可选输入")+(r.active?" · 运行中":" · 已暂停"):
    isObjects(r)?"对象组成 · 固定":firstEvidence(r)?.kind==="build"?"构建依赖 · 固定":"源码引用 · 固定";
}
