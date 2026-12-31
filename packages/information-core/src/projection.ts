import {planGraphSave,type GraphGroup,type StructuralLink} from "./save.js";

export type Position = {
  node:string; card:string; member:string; added:number;
  graph:string|null; placement:string|null;
};
export type GraphInfo = {id:string; anchor:string; created:number; title:string; version:number};
export type CanvasVertex = {id:string; title:string; x:number; y:number; added?:number};
export type CanvasLink = StructuralLink & {label:string;description?:string;directed:boolean;mergeTarget?:string};
export type ObjectStructure = {
  anchor:string;
  nodes:{id:string;card:string;x:number;y:number;added:number}[];
  edges:{id:string;source:string;target:string;label:string;description?:string;directed:boolean}[];
};
type Prior = {positions:Position[];graphs:GraphInfo[];edges:CanvasLink[]};
type Draft = {nodes:CanvasVertex[];edges:CanvasLink[]};

/** Only send affected old graphs and their new neighbours to the partitioner.
 * Changes to labels, directions or coordinates update the snapshot below
 * without creating new identities. All parameters are scoped to one canvas. */
export function projectCanvas(prior:Prior, draft:Draft, now:number, allocate:()=>string) {
  const before = new Map(prior.positions.map(p=>[p.node,p]));
  const vertices = new Map(draft.nodes.map(n=>[n.id,n]));
  const history = new Map(prior.graphs.map(g=>[g.id,g]));
  const byGraph = new Map<string,Position[]>();
  for (const p of prior.positions) if (p.graph) {
    if (!byGraph.has(p.graph)) byGraph.set(p.graph,[]);
    byGraph.get(p.graph)!.push(p);
  }
  const positions = new Map<string,Position>();
  const touched = new Set<string>();
  const touch = (id:string) => {
    const graph = before.get(id)?.graph;
    if (graph) touched.add(graph);
    else touchedNodes.add(id);
  };
  const touchedNodes = new Set<string>();
  for (const n of draft.nodes) {
    const old = before.get(n.id);
    if (!old) touch(n.id);
    positions.set(n.id,old ? {...old} : {
      node:n.id,card:allocate(),member:n.id,added:n.added ?? now,graph:null,placement:null
    });
  }
  for (const p of prior.positions) if (!positions.has(p.node)) touch(p.node);

  const oldEdges = new Map(prior.edges.map(e=>[e.id,e]));
  const links = new Map<string,CanvasLink>();
  const relations = new Set<string>();
  const targets = new Set<string>();
  for (const edge of draft.edges) {
    const old = oldEdges.get(edge.id);
    oldEdges.delete(edge.id);
    const samePair = old && (old.source===edge.source && old.target===edge.target
      || old.target===edge.source && old.source===edge.target);
    const role = edge.role ?? (samePair ? old?.role : undefined);
    if (!positions.has(edge.source) || !positions.has(edge.target)) {
      if (old && old.role!=="relation") {touch(old.source);touch(old.target);}
      continue;
    }
    if (role==="relation") relations.add(edge.id);
    else links.set(edge.id,{...edge,role});
    if (edge.mergeTarget) targets.add(edge.mergeTarget);
    if (!samePair || (role==="relation")!==(old?.role==="relation") || edge.mergeTarget) {
      if (old && old.role!=="relation") { touch(old.source); touch(old.target); }
      if (role!=="relation") { touch(edge.source); touch(edge.target); }
    }
  }
  for (const old of oldEdges.values()) if (old.role!=="relation") {
    touch(old.source);touch(old.target);
  }
  for (const id of touched) for (const p of byGraph.get(id) ?? []) touchedNodes.add(p.node);
  const previous = [...touched].map(id=>{
    const g=history.get(id)!;
    const members=byGraph.get(id)!;
    const anchor = members.find(p=>p.member===g.anchor);
    if (!anchor) throw Error("invalid_history");
    return {id,created:g.created,anchor:anchor.node,nodes:members.map(p=>p.node)};
  });
  const plan = !touchedNodes.size ? {graphs:[],relations:[],emptied:[]} : planGraphSave({
    previous,targets:[...targets],
    nodes:[...touchedNodes].flatMap(id=>{
      const p = positions.get(id);
      return p ? [{id,added:p.added}] : [];
    }),
    edges:[...links.values()].filter(e=>touchedNodes.has(e.source)||touchedNodes.has(e.target))
  });
  for (const id of plan.relations) {links.delete(id);relations.add(id);}
  const merged:{from:string;to:string}[] = [];
  const changes = new Map<string,{info:GraphInfo;group:GraphGroup}>();
  for (const group of plan.graphs) {
    const old = group.retained && history.get(group.retained);
    const origin = history.get(group.sources[0]);
    const title = origin && group.branch ? origin.title+" · 分支 "+group.branch
      : vertices.get(group.anchor)!.title.trim() || "未命名联图";
    const info = old ? {...old} : {id:allocate(),version:1,created:now,title,anchor:""};
    info.anchor=positions.get(group.anchor)!.member;
    const placement = old ? byGraph.get(old.id)![0].placement! : allocate();
    for (const id of group.nodes) {
      const p = positions.get(id)!;
      p.graph = info.id;
      p.placement = placement;
    }
    for (const from of group.merged) merged.push({from,to:info.id});
    changes.set(info.id,{info,group});
  }
  const snapshots = new Map<string,ObjectStructure>();
  const graphs = new Map<string,GraphInfo>();
  const anchors = new Map<string,CanvasVertex>();
  for (const p of positions.values()) if (p.graph) {
    const info = changes.get(p.graph)?.info ?? history.get(p.graph)!;
    graphs.set(info.id,info);
    if (p.member===info.anchor) anchors.set(info.id,vertices.get(p.node)!);
  }
  for (const info of graphs.values()) snapshots.set(info.id,{anchor:info.anchor,nodes:[],edges:[]});
  for (const p of positions.values()) if (p.graph) {
    const n = vertices.get(p.node)!, base = anchors.get(p.graph)!;
    snapshots.get(p.graph)!.nodes.push({
      id:p.member, card:p.card, x:n.x-base.x, y:n.y-base.y, added:p.added
    });
  }
  for (const e of links.values()) {
    const a=positions.get(e.source)!, b=positions.get(e.target)!;
    if (!a.graph || a.graph!==b.graph) throw Error("inconsistent_graph_membership");
    snapshots.get(a.graph)!.edges.push({id:e.id,source:a.member,target:b.member,label:e.label,...(e.description!==undefined?{description:e.description}:{}),directed:e.directed});
  }
  return {positions,graphs,changes,snapshots,relations,merged,emptied:plan.emptied};
}
