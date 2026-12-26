import {api,post} from "../api";
import {spaceObjectListSchema,spaceObjectDetailSchema,type ObjectKind,type SpaceObjectDetail} from "@co-growth/contracts/graph";
import type {CanvasDetail,CanvasDraft} from "../types";
export type View={id:string;object:string;title:string;count:number;version:number};
export type Catalog={spaces:{id:string;title:string}[];views:View[]};
export type Filter=ObjectKind|"favorites";
export type LocalObject=SpaceObjectDetail&{parent?:string;reason?:string};
export type Version={version:number;saved:number;title:string};
export type LinkRequest={object:string;mode:"one"|"all"|"link";view?:string;placement?:string;base?:string;include?:string[]};
export type Preview={token:string;base:string;count:number;choices:{
  id:string;version:number;title:string;reason:string;summary:string;changes:string[];
  different:boolean;selected:boolean;positions:SpaceObjectDetail["positions"]
}[]};
export type Receipt={view?:string;object?:string;node?:string;space?:string;removed?:number;version?:number};
export type LocalCommand={action:"save";draft:CanvasDraft;view:string;version:number}
 |{action:"newCanvas"|"newSpace";title:string}
 |{action:"place";view:string;version:number;object:string;independent:boolean}
 |{action:"removeView";view:string;version:number}
 |{action:"archive"|"restore";object:string;version:number}
 |{action:"link";request:LinkRequest;token:string};

export function localLibrary(space:string) {
  const root="/spaces/"+encodeURIComponent(space);
  const objects=root+"/objects";
  return {
    catalog:()=>api<Catalog>(root+"/catalog"),
    read:(view:string)=>api<CanvasDetail>(root+"/views/"+encodeURIComponent(view)),
    list:async(filter:Filter,offset:number,signal:AbortSignal)=>{
      const q=filter==="favorites"?"favorites=1":"kind="+filter;
      return spaceObjectListSchema.parse(await api(objects+"?"+q+"&offset="+offset,{signal}));
    },
    object:async(key:string,signal?:AbortSignal):Promise<LocalObject>=>{
      const raw=await api<LocalObject>(objects+"/"+encodeURIComponent(key),{signal});
      const parsed=spaceObjectDetailSchema.parse(raw);
      if(parsed.teamId!==space)throw Error("空间已切换，请重新打开。");
      return {...parsed,parent:raw.parent,reason:raw.reason};
    },
    history:(key:string)=>api<Version[]>(objects+"/"+encodeURIComponent(key)+"/history"),
    preview:(request:LinkRequest,signal?:AbortSignal)=>post<Preview>(root+"/commands/"+crypto.randomUUID(),{action:"preview",request},{signal}),
    send:(command:LocalCommand,key:string=crypto.randomUUID())=>post<Receipt>(root+"/commands/"+key,command)
  };
}
export type Repository=ReturnType<typeof localLibrary>;
export const failure=(e:unknown)=>e instanceof Error?e.message:"操作未完成";
export function safeDraft(input:CanvasDraft):CanvasDraft{
  return {...input,edges:input.edges.map(({mergeTarget, ...edge})=>edge),nodes:input.nodes.map(({identity, ...node})=>node)};
}
