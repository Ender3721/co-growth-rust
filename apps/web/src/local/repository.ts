import {api,post} from "../api";
import {cardCatalogSchema,projectSearchSchema,spaceObjectListSchema,spaceObjectDetailSchema,projectPageSchema,type ProjectCategory,type ObjectKind,type SpaceObjectDetail} from "@co-growth/contracts/graph";
import type {CanvasDetail,CanvasDraft,CanvasMedia} from "../types";
export type View={id:string;object:string;title:string;count:number;updated:number;version:number};
type ActivityDay={day:string;count:number};
export type AccountOverview={counts:Record<ObjectKind,number>;recentCards:string[];recentCanvases:string[]};
export type Catalog={overview?:AccountOverview|null;activity:ActivityDay[];accountActivity?:ActivityDay[]|null;counts:Record<ObjectKind,number>|null;spaces:{id:string;title:string;canvases?:number|null}[];views:View[]};
export type DocumentNode={id:string;title:string;content:string;comment?:string;subtitle?:string;sourceTerm?:string;x:number;y:number;media?:CanvasMedia[]};
export type ProjectDocument={canInclude:boolean;privacyLocked?:boolean;id:string;space:string;version:number;kind:"graph"|"card";title:string;
  nodes:DocumentNode[];edges:import("@co-growth/contracts/graph").LinkedGraphEdge[]};
export type Filter=ObjectKind|"favorites";
export type LocalObject=SpaceObjectDetail&{parent?:string;reason?:string};
export type Version={version:number;saved:number;title:string};
export type {LinkRequest,LinkPreview as Preview} from "@co-growth/contracts/graph";
import {linkPreviewSchema,linkRequestSchema,type LinkRequest} from "@co-growth/contracts/graph";
export type Receipt={view?:string;object?:string;node?:string;space?:string;removed?:number;version?:number};
export type LocalCommand={action:"save";draft:CanvasDraft;view:string;version:number}
 |{action:"newCanvas";title:string;draft?:CanvasDraft}
 |{action:"newSpace";title:string}
 |{action:"renameSpace";id:string;previous:string;title:string}
 |{action:"newCard";title:string;content:string}
 |{action:"editCard";object:string;version:number;title:string;content:string}
 |{action:"newGraph";title:string;members:string[]}
 |{action:"includeProject";object:string;version:number}
 |{action:"pinProject";object:string;pinned:boolean}
 |{action:"removeProject";object:string;removed:boolean}
 |{action:"place";view:string;version:number;object:string;independent:boolean}
 |{action:"removeView";view:string;version:number}
 |{action:"archive"|"restore";object:string;version:number}
 |{action:"link";request:LinkRequest;token:string};

export function localLibrary(space:string) {
  const root="/spaces/"+encodeURIComponent(space);
  const objects=root+"/objects";
  const restores=new Map<string,string>();
  return {
    catalog:()=>api<Catalog>(root+"/catalog"),
    cardCatalog:async(category:ProjectCategory,catalog:"cards"|"personal"|"packs"|"linked",lengths:boolean,signal:AbortSignal)=>{
      const params=new URLSearchParams({kind:"card",category,catalog,lengths:String(lengths)});
      const data=cardCatalogSchema.parse(await api(root+"/projects?"+params,{signal}));
      if(data.space!==space)throw Error("项目列表已变化，请重新打开。");
      return data;
    },
    projects:async(kind:ObjectKind,category:ProjectCategory,offset:number,signal:AbortSignal,ids?:string[])=>{
      const params=new URLSearchParams({kind,category,offset:String(offset)});
      if(ids)params.set("ids",JSON.stringify(ids));
      const data=projectPageSchema.parse(await api(root+"/projects?"+params,{signal}));
      if(data.space!==space||data.kind!==kind||data.offset!==offset)throw Error("项目列表已变化，请重新打开。");
      return data;
    },
    document:async(id:string,signal:AbortSignal)=>{
      const data=await api<ProjectDocument>(root+"/projects/"+encodeURIComponent(id),{signal});
      if(data.id!==id||data.space!==space||!["graph","card"].includes(data.kind)||!data.nodes.length)
        throw Error("找不到项目内容，请重新打开。");
      return data;
    },
    read:(view:string)=>api<CanvasDetail>(root+"/views/"+encodeURIComponent(view)),
    recentStars:async(signal:AbortSignal)=>spaceObjectListSchema.parse(
      await api(objects+"?favorites=1&kind=card",{signal})).items.slice(0,6),
    search:async(term:string,signal:AbortSignal)=>{
      const result=projectSearchSchema.parse(await api(objects+"?q="+encodeURIComponent(term),{signal}));
      if(result.items.some(item=>item.teamId!==space))throw Error("空间已切换，请重新打开。");
      return result;
    },
    list:async(filter:Filter,offset:number,signal:AbortSignal)=>{
      const q=filter==="favorites"?"favorites=1":"kind="+filter;
      return spaceObjectListSchema.parse(await api(objects+"?"+q+"&offset="+offset,{signal}));
    },
    object:async(key:string,signal?:AbortSignal,sources=false):Promise<LocalObject>=>{
      const raw=await api<LocalObject>(objects+"/"+encodeURIComponent(key)+(sources?"?sources=true":""),{signal});
      const parsed=spaceObjectDetailSchema.parse(raw);
      if(parsed.teamId!==space)throw Error("空间已切换，请重新打开。");
      return {...parsed,parent:raw.parent,reason:raw.reason};
    },
    history:(key:string)=>api<Version[]>(objects+"/"+encodeURIComponent(key)+"/history"),
    preview:async(request:LinkRequest,signal?:AbortSignal)=>linkPreviewSchema.parse(await post(root+"/commands/"+crypto.randomUUID(),{action:"preview",request:linkRequestSchema.parse(request)},{signal})),
    send:async(command:LocalCommand,key?:string)=>{
      const write=(id:string)=>post<Receipt>(root+"/commands/"+id,command);
      if(command.action!=="restore"||key!==undefined)return write(key??crypto.randomUUID());
      // The Rust command receipt already survives a lost response. Reuse
      // its key until acknowledgement, then allow another deliberate copy.
      const source=JSON.stringify([command.object,command.version]);
      const id=restores.get(source)??crypto.randomUUID();
      restores.set(source,id);
      const receipt=await write(id);
      if(restores.get(source)===id)restores.delete(source);
      return receipt;
    }
  };
}
export type Repository=ReturnType<typeof localLibrary>;
export const failure=(e:unknown)=>e instanceof Error?e.message:"操作未完成";
export function safeDraft(input:CanvasDraft):CanvasDraft{
  return {...input,edges:input.edges.map(({mergeTarget, ...edge})=>edge),nodes:input.nodes.map(({identity, ...node})=>node)};
}
