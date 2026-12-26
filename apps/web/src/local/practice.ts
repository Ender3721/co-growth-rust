export type Question={id:string;title:string;version:number;result:"again"|"learned"|null;time:number|null};
export const prioritize=(items:Question[])=>[...items].sort((a,b)=>Number(b.result==="again")-Number(a.result==="again"));
export function repeat(queue:Question[],item:Question):Question[]{
  const next=[...queue];
  next.splice(Math.min(3,next.length),0,{...item,result:"again"});
  return next;
}
