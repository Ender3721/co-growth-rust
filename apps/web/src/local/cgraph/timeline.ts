import type {FlowOp,FlowPort,FlowReport,FlowRequest} from "@co-growth/contracts/graph";
import type {Recording} from "./useFlowRun";

type NodeEvent=FlowReport["rounds"][number]["nodes"][number];
type Message=FlowReport["rounds"][number]["edges"][number];
type Wire=FlowRequest["edges"][number];
type Step={
  round:number;
  node:NodeEvent;
  feedback:boolean;
  offset:number;
  packets:Map<string,{text:string;remaining:number}>;
};
export type Timeline={
  steps:Step[];
  ops:Map<string,FlowOp>;
  wires:Map<string,Wire>;
  result:FlowReport;
};

// Play the Rust schedule. A step never recomputes a node or infers wiring
// from a label. Co-issued names/counts advance together. Only split a short
// batch for legibility, keeping long lists bounded and intact in the report.
export function timeline({request,result}:Recording):Timeline{
  const ops=new Map(request.nodes.map(n=>[n.id,n.op]));
  const wires=new Map(request.edges.map(e=>[e.id,e]));
  const steps:Step[]=[];
  result.rounds.forEach((round,index)=>{
    const sends=new Map<string,Message[]>();
    for(const e of round.edges){
      const line=wires.get(e.id);
      if(!line)continue;
      const rows=sends.get(line.source)??[];
      rows.push(e);
      sends.set(line.source,rows);
    }
    for(const feedback of [false,true]){
      for(const node of round.nodes){
        const batch=(sends.get(node.id)??[]).filter(e=>e.values.length&&(wires.get(e.id)?.port==="feedback")===feedback);
        if(feedback&&!batch.length)continue;
        const count=Math.min(4,Math.max(1,...batch.map(e=>e.values.length)));
        for(let i=0;i<count;i++){
          const packets:Step["packets"]=new Map();
          for(const e of batch)if(i<e.values.length){
            packets.set(e.id,{text:e.values[i],remaining:i===count-1?e.values.length-count:0});
          }
          steps.push({round:index,node,feedback,offset:i,packets});
        }
      }
    }
  });
  return {steps,ops,wires,result};
}

// Inspect only what has reached this particular lane at the playhead.
// The fourth packet may represent the rest of a large batch.
export function deliveries(play:Timeline,id:string,index:number,delivered:boolean){
  const counts=new Map<number,number>();
  for(let i=0;i<play.steps.length&&(i<index||i===index&&delivered);i++){
    const step=play.steps[i],packet=step.packets.get(id);
    if(packet)counts.set(step.round,step.offset+1+packet.remaining);
  }
  return Array.from(counts,([r,count])=>({
    round:r+1,values:play.result.rounds[r].edges.find(e=>e.id===id)!.values.slice(0,count)
  })).reverse();
}

export type CardFrame={
  op:FlowOp;active:boolean;values?:string[];waiting?:string[];excluded?:string[];
  incoming?:{port:FlowPort;text:string}[];
  pairs?:string[];
};
export function frameAt(play:Timeline,position:number,delivered=true){
  const step=play.steps[position];
  const cards=new Map<string,CardFrame>();
  for(const [id,op] of play.ops)cards.set(id,{op,active:id===step.node.id});
  // Only reveal results that have actually been reached. A collector keeps
  // earlier rounds. Ordinary nodes retain their last value while idle.
  for(let r=0;r<=step.round;r++){
    const {nodes,edges}=play.result.rounds[r];
    for(const event of nodes){
      const card=cards.get(event.id);
      if(card){
        if(card.op==="collect")(card.values??=[]).push(...event.values);
        else if(card.op!=="when"||event.values.length||!card.values)card.values=event.values;
        card.waiting=event.waiting;
      }
      if(r===step.round&&!step.feedback&&event===step.node)break;
    }
    if(r===step.round)break;
    for(const msg of edges){
      const line=play.wires.get(msg.id);
      if(line?.port!=="feedback")continue;
      const card=cards.get(line.target);
      if(card?.op==="frequency")(card.excluded??=[]).push(...msg.values);
    }
  }
  // Keep the last delivered row visible while the next travels. A pending
  // packet cannot be consumed just because it has left its source.
  const delivery=delivered?step:step.offset?play.steps[position-1]:undefined;
  if(!delivery)return {step,cards};
  for(const [id,payload] of delivery.packets){
    const line=play.wires.get(id)!;
    const target=cards.get(line.target);
    if(target)(target.incoming??=[]).push({port:line.port,text:payload.text});
  }
  // Pair the actual arrays per destination. One statistic can feed several
  // pickers. Never zip wires merely because they have similar captions.
  for(const [id,card] of cards){
    if(!card.incoming||!(card.op==="highest"||card.op==="lowest"))continue;
    const inputs=play.result.rounds[step.round].edges.filter(e=>play.wires.get(e.id)?.target===id);
    const names=inputs.find(e=>play.wires.get(e.id)?.port==="names")?.values;
    const counts=inputs.find(e=>play.wires.get(e.id)?.port==="counts")?.values;
    if(names&&counts&&names.length===counts.length)
      card.pairs=names.slice(0,delivery.offset+1).map((name,i)=>name+" × "+counts[i]);
  }
  return {step,cards};
}
