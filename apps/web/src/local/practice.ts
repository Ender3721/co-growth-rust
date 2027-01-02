export type Question={id:string;title:string;version:number;result:"again"|"learned"|null;time:number|null;attempts?:number};
export const prioritize=<T extends Question>(items:T[])=>[...items].sort((a,b)=>Number(b.result==="again")-Number(a.result==="again"));
export function repeat<T extends Question>(queue:T[],item:T):T[]{
  const next=[...queue];
  next.splice(Math.min(3,next.length),0,{...item,result:"again"});
  return next;
}
