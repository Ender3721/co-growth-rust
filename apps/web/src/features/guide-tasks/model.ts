import type {GuideProgress,GuideTask} from "@co-growth/contracts/space-features";
export type Task=GuideTask;
export type Progress=GuideProgress;
export type ProgressStore={
  read:(signal:AbortSignal)=>Promise<Progress>;
  write:(previous:number,change:Progress)=>Promise<void>;
};
export const empty=():Progress=>({version:0,goal:"",tasks:[]});
export type Edit={type:"goal";goal:string}|{type:"add";title:string;node?:string}
  |{type:"remove"|"toggle";id:string}|{type:"attach";id:string;node?:string};

export function edit(before:Progress,op:Edit):Progress{
  const next={...before,version:before.version+1};
  switch(op.type){
    case "goal":return {...next,goal:op.goal.trim().slice(0,180)};
    case "add":{
      const title=op.title.trim().slice(0,240);
      if(!title||before.tasks.length>=500)return before;
      return {...next,tasks:[...before.tasks,{id:crypto.randomUUID(),done:false,title,node:op.node}]};
    }
    case "remove":return {...next,tasks:before.tasks.filter(t=>t.id!==op.id)};
    case "attach":return {...next,tasks:before.tasks.map(t=>t.id===op.id?{...t,node:op.node}:t)};
    case "toggle":return {...next,tasks:before.tasks.map(t=>t.id===op.id?{...t,done:!t.done}:t)};
  }
}
