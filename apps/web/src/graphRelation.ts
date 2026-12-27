import type { LinkedGraphEdge } from "@co-growth/contracts/graph";

export type RelationAction = "reverse" | "toggle-directed";

export function changeRelation<T extends LinkedGraphEdge>(edge: T, action: RelationAction): T {
  if (action === "toggle-directed") return { ...edge, directed: edge.directed === false };
  return edge.directed === false ? edge : { ...edge, source: edge.target, target: edge.source };
}

// A full editor snapshot must also send the default when undo restores a legacy edge.
export function withRelationDirection<T extends LinkedGraphEdge>(edge: T) {
  return edge.directed === undefined ? { ...edge, directed: true } : edge;
}

export function relationMarkers<T>(directed: boolean | undefined, reverse: boolean, arrow: T) {
  if (directed === false) return {};
  return reverse ? { markerStart: arrow } : { markerEnd: arrow };
}

// A readable excerpt for people. Only the document formats are used for import.
export function relationDescriptions(nodes:readonly {id:string;title:string}[],
  edges:readonly Pick<LinkedGraphEdge,"id"|"source"|"target"|"directed"|"label"|"description">[]){
  const names=new Map(nodes.map(node=>[node.id,node.title.trim()]));
  const counts=new Map<string,number>();
  for(const name of names.values())counts.set(name,(counts.get(name)??0)+1);
  const endpoint=(id:string)=>{
    const name=names.get(id);
    return !name?id:counts.get(name)===1?name:name+" ["+id+"]";
  };
  return edges.map(edge=>{
    const label=edge.label?"「"+edge.label+"」":"";
    const line=endpoint(edge.source)+" "+label+(edge.directed===false?"—":"→")+" "+endpoint(edge.target);
    return edge.description?line+"\n  "+edge.description.replace(/\r?\n/g,"\n  "):line;
  }).join("\n\n");
}
