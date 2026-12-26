import type {Command,Diagram,Route} from "./model";

export type WireAction={title:string;command:Command;shortcut?:string};

// Gesture, menu and keyboard requests share the same preflight. The host still
// validates the revision, previews the impact and asks before applying it.
export function wireError(d:Diagram,command:Command){
  const {slot,id,op}=command;
  const p=d.ports.find(p=>p.id===slot);
  if(!p)return "没有这个输入，原接线已保留。";
  if(op==="disconnect")return p.connected.includes(id)?"":"这条接线已改变，请重新选择。";
  if(!p.installed)return "请先加入接收模块。";
  if(!p.providers.includes(id))return "这个输入不接受该实现，原接线已保留。";
  if(!d.nodes.find(n=>n.id===id)?.enabled)return "请先加入并启用提供模块。";
  if(p.connected.includes(id))return "已接入，无需重复连接。";
  if(p.max>1&&p.connected.length>=p.max)return "输入已满，请先断开一条接线。";
  if(!p.connectable.includes(id))return "这条接线会造成依赖冲突，原接线已保留。";
  return "";
}
export function wireActions(d:Diagram,route:Route):WireAction[]{
  const p=d.ports.find(p=>p.id===route.port&&p.consumer===route.consumer);
  if(!p||!p.connected.includes(route.provider))return [];
  const actions:WireAction[]=[{title:"预览断开",shortcut:"Delete",
    command:{op:"disconnect",slot:p.id,id:route.provider}}];
  for(const id of p.connectable){
    const command:Command={op:"connect",slot:p.id,id};
    if(!wireError(d,command))actions.push({command,
      title:(p.max===1?"换用":"接入")+(d.nodes.find(n=>n.id===id)?.name||id)});
  }
  return actions;
}
