import {agentDisplayNumber, type CanvasAgentIdentity} from "@co-growth/contracts/graph";
import {t} from "./i18n";

export function agentConnectionColor(id:string) {
  let hash=0;
  for(const ch of id)hash=(hash*31+ch.charCodeAt(0))>>>0;
  return `hsl(${hash%360} 40% 85%)`;
}
type AgentLabel={id?:string;connection_id?:string;name:string;display_no?:number};
export function agentNumber(agent:AgentLabel) {
  return agent.display_no ? agentDisplayNumber(agent.display_no) : (agent.id||agent.connection_id||"").slice(-6).toUpperCase();
}
export const agentLabel=(agent:AgentLabel)=>[agent.name,agentNumber(agent)].filter(Boolean).join(" · ");
export const recipientTitle=(agent:CanvasAgentIdentity)=>t("给 {0}",agentLabel(agent));
