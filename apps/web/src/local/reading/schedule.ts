import type {StudyCard} from "./progress";

// A self-assessment stays local. A later account review takes precedence over it.
export function schedule(card:StudyCard){
  const remoteTime=Date.parse(card.last??"")||0;
  const local=!!card.time&&card.time>remoteTime;
  const last=local?card.time!:remoteTime;
  const next=local?last+(card.result==="learned"?86400000:0):Date.parse(card.next??"")||0;
  return {last,next,local,attempts:(card.attempts??0)+(card.remoteAttempts??0)};
}
export const due=(card:StudyCard,now:number)=>schedule(card).next<=now;

export type Practice={mode:"due"|"all";queue:StudyCard[];finished:ReadonlySet<string>;count:number};
export function reconcile(session:Practice,cards:StudyCard[],now:number){
  const members=new Map(cards.map(c=>[c.id,c]));
  const queue=session.queue.flatMap(c=>{
    const present=members.get(c.id);
    if(!present)return [];
    members.delete(c.id);
    return [present];
  });
  for(const card of members.values()){
    if(session.finished.has(card.id)||(session.mode==="due"&&!due(card,now)))continue;
    queue.push(card);
  }
  return {...session,queue};
}
