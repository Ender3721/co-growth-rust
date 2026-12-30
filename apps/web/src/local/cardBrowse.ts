import type {CardCatalog,ProjectCategory,ProjectPage} from "@co-growth/contracts/graph";
import type {CardOrder} from "../cardSort";
import type {Repository} from "./repository";

export const personalKinds=["personality","learning","work_orientation","basic_info","experience","speech_style"] as const;
export const contentKinds=["knowledge","engineering"] as const;
export const typeNames={
  knowledge:"知识卡",engineering:"工程卡",personality:"性格倾向卡",learning:"学习倾向卡",
  work_orientation:"工作取向卡",basic_info:"基本信息卡",experience:"经历经验卡",speech_style:"说话风格卡"
};
type Kind=keyof typeof typeNames;
type CardKey=CardCatalog["cards"][number];
export type CardFilters={
  family?:"content"|"personal"; order?:CardOrder; view?:"list"|"packs"|"linked";
  subtype?:Kind|null; group?:string;
};
export type CardDetails={
  available:boolean; gem?:CardCatalog["gem"]; groups:{id:string;name:string;count:number}[];
  group?:string; subtype?:Kind|null; counts:Partial<Record<Kind,number>>;
};
export type LibraryPage=ProjectPage&{details?:CardDetails};

const titleOrder=new Intl.Collator("zh-CN-u-co-pinyin",{sensitivity:"base",numeric:true});
function compare(a:CardKey,b:CardKey,order:CardOrder){
  if(a.pinned!==b.pinned)return a.pinned?-1:1;
  if(order==="original")return 0;
  const direction=order.endsWith("-asc")?1:-1;
  if(order.startsWith("title")){
    const left=a.title.trim(),right=b.title.trim();
    if(!left||!right)return Number(!left)-Number(!right);
    return direction*titleOrder.compare(left,right);
  }
  const field=order.startsWith("created")?"created":order.startsWith("updated")?"updated":"length";
  const left=a[field],right=b[field];
  const absent=(n?:number)=>n==null||(field!=="length"&&n===0);
  if(absent(left)||absent(right))return Number(absent(left))-Number(absent(right));
  return direction*(left!-right!);
}

// The index contains no body or media bytes. Only the current page crosses
// the normal preview boundary, where access and visibility are checked again.
export function selectCards(index:CardCatalog,{family,order="original",view="list",subtype,group}:CardFilters){
  const counts:CardDetails["counts"]={};
  const personal=family==="personal";
  const kinds:readonly Kind[]=personal?personalKinds:contentKinds;
  let cards=index.cards;
  if(family){
    cards=cards.filter(item=>!item.privacyLocked&&kinds.includes(item.type??"knowledge"));
    for(const item of cards){
      const kind=item.type??"knowledge";
      counts[kind]=(counts[kind]??0)+1;
    }
    // A long list of automatic experience logs should not hide an existing
    // preference card. An explicit "all" (null) survives sorting and paging.
    if(personal&&subtype===undefined)subtype=personalKinds.find(key=>key!=="experience"&&counts[key])
      ??personalKinds.find(key=>counts[key])??personalKinds[0];
    if(subtype)cards=cards.filter(item=>(item.type??"knowledge")===subtype);
  }
  const groups:CardDetails["groups"]=[];
  if(view!=="list"&&!(personal&&view==="packs")){
    const valid=new Map(cards.map(item=>[item.id,item]));
    const options=index.groups??[];
    for(const item of options){
      groups.push({id:item.id,name:item.name,count:item.cards.filter(id=>valid.has(id)).length});
    }
    group=groups.find(item=>item.id===group)?.id??groups.find(item=>item.count)?.id??groups[0]?.id;
    const ids=options.find(item=>item.id===group)?.cards??[];
    const included=new Set(ids);
    cards=view==="linked"?cards.filter(item=>included.has(item.id)):ids.flatMap(id=>valid.has(id)?[valid.get(id)!]:[]);
  }
  const details:CardDetails={available:index.available,gem:index.gem,groups,group,counts,subtype};
  return {details,cards:[...cards].sort((a,b)=>compare(a,b,order))};
}

export async function browseCards(repo:Repository,category:ProjectCategory,offset:number,filters:CardFilters,signal:AbortSignal):Promise<LibraryPage>{
  const {family,order="original",view="list"}=filters;
  if(!family&&order==="original"&&view==="list")return repo.projects("card",category,offset,signal);
  const mode=view==="linked"?"linked":family==="personal"?"personal":view==="packs"?"packs":"cards";
  const index=await repo.cardCatalog(category,mode,order.startsWith("length"),signal);
  const {details,cards}=selectCards(index,filters);
  const {space,limit}=index;
  const ids=cards.slice(offset,offset+limit).map(item=>item.id);
  const page=ids.length?await repo.projects("card",category,0,signal,ids):null;
  const items=page?.items??[];
  items.sort((a,b)=>ids.indexOf(a.id)-ids.indexOf(b.id));
  return {kind:"card",space,limit,offset,total:cards.length,items,details};
}
