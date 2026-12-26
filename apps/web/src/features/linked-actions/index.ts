import { linkedGraphCardNode, linkedGraphChain, linkedGraphConnected, linkedGraphKeepConversationTogether,
  linkedGraphRegroup, type LinkedGraphAnalysis, type LinkedGraphKind,
  type LinkedGraphNode, type Submission } from "../linked-data";
import { withRelationDirection } from "../../graphRelation";
import type { Card } from "../../types";
import { createLinkedSession } from "./session";
import { editGraph } from "./edit";
import { createHistory } from "./history";
import { topology } from "./topology";
export * from "./topology";

export { createLinkedSession, editGraph };
export type { GraphSnapshot } from "./edit";

function fromCards(workspace:string, kind:LinkedGraphKind, title:string, cards:Card[], chosen:string[], request:string,
  arrange:(nodes:LinkedGraphNode[],edges:Submission["edges"])=>LinkedGraphNode[]): Submission | undefined {
  const selected = chosen.map(id=>cards.find(card=>card.id===id)).filter((card):card is Card=>!!card);
  if (!selected.length) return;
  const draft = selected.map(linkedGraphCardNode);
  const edges = linkedGraphChain(draft);
  return {title,team_id:workspace,kind,nodes:arrange(draft,edges),edges,source:{
    type:"card_selection",card_ids:selected.map(card=>card.id),creation_request_id:request
  },classification_feedback:{}};
}

function fromTopic(workspace:string, kind:LinkedGraphKind, current:LinkedGraphAnalysis,
  group:LinkedGraphAnalysis["groups"][number], original:LinkedGraphAnalysis):Submission {
  const nodes = current.nodes.filter(n=>n.group===group.id).map(
    ({group:_group, original_group:_oldGroup, original_card_type:_oldType, ...node})=>node);
  const ids = new Set(nodes.map(n=>n.id));
  const edges = current.edges.filter(e=>ids.has(e.source) && ids.has(e.target)).map(withRelationDirection);
  return {
    title:group.title.trim() || current.title,team_id:workspace,kind,nodes,edges,
    source:{...current.source,group_id:group.id,group_title:group.title},
    classification_feedback:{receipt:original.analysis_feedback.receipt || original.receipt,original_group_id:group.id}
  };
}

export const linkedActions = {
  createSession:createLinkedSession, createHistory, edit:editGraph, topology,
  connected:linkedGraphConnected, fromCards, fromTopic,
  importConversation:linkedGraphKeepConversationTogether, regroup:linkedGraphRegroup,
};
export type LinkedActions = typeof linkedActions;
