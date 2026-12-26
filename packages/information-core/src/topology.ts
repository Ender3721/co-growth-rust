import { invoke } from "./bridge.js";

export type Vertex = { id: string };
export type Link = { id?: string; source: string; target: string; label?: string; directed?: boolean };
export type GraphProblem = "empty" | "disconnected" | "duplicate_node" | "duplicate_edge" | "edge_endpoint_missing" | "self_edge";
type RawPartition = { components: number[][]; incoming: number[]; connected: boolean; invalid: GraphProblem | null };

// Each call owns its interning table. No UUID parsing, delimiter-based pairs
// or media transfer. Distinct object, node and edge ID domains stay separate.
function encode(nodes: readonly Vertex[], edges: readonly Link[]) {
  const ids = new Map<string,number>(), strings: string[] = [];
  const intern = (value: string) => {
    let i = ids.get(value);
    if (i === undefined) { i = strings.push(value) - 1; ids.set(value,i); }
    return i;
  };
  const read = (i: number) => strings[i];
  const link = (edge: Link) => ({
    source:intern(edge.source), target:intern(edge.target),
    id:edge.id === undefined ? undefined : intern(edge.id),
    undirected:edge.directed === false || undefined, named:!!edge.label?.trim() || undefined
  });
  const graph = {nodes:nodes.map(n=>intern(n.id)),edges:edges.map(link)};
  const partition = (p: RawPartition) => {
    const components = p.components.map(ids=>ids.map(read));
    return {
      components, connected:p.connected, invalid:p.invalid,
      valid:!p.invalid || p.invalid==="disconnected" || p.invalid==="empty",
      isolatedNodeIds:components.flatMap(group=>group.length===1 ? group : []),
      incoming:new Set(p.incoming.map(read))
    };
  };
  return {graph,intern,read,link,partition};
}

export function partitionGraph(nodes: readonly Vertex[], edges: readonly Link[]) {
  const c = encode(nodes,edges);
  return c.partition(invoke<RawPartition>({partition:c.graph}));
}
export type Partition = ReturnType<typeof partitionGraph>;

export function canvasTopology(nodes: readonly Vertex[], edges: readonly Link[], drawings: Iterable<string>, attachments: readonly Link[]) {
  const c = encode(nodes,edges);
  const result = invoke<{
    content:RawPartition; visual:RawPartition | null;
    cardEdges:number[]; visualEdges:number[]; attachments:number[];
  }>({canvas:{graph:c.graph,drawings:Array.from(drawings,c.intern),attachments:attachments.map(c.link)}});
  return {
    ...result,
    content:c.partition(result.content),
    visual:result.visual ? c.partition(result.visual) : undefined
  };
}

export function repairConversation(nodes: readonly Vertex[], edges: readonly Link[]) {
  const c = encode(nodes,edges);
  const changes = invoke<{retained:number[];bridges:[number,number][]}>({repair:c.graph});
  return {retained:changes.retained,bridges:changes.bridges.map(([a,b])=>({source:c.read(a),target:c.read(b)}))};
}

export function branchIds(nodes: readonly Vertex[], edges: readonly Link[], node: string) {
  const c = encode(nodes,edges);
  return invoke<number[]>({branch:{graph:c.graph,node:c.intern(node)}}).map(c.read);
}

export function parentOptions(nodes: readonly Vertex[], edges: readonly Link[], node: string) {
  const c = encode(nodes,edges);
  const result = invoke<{eligible:number[];automaticDetach:number|null}>({parents:{graph:c.graph,node:c.intern(node)}});
  return {
    eligible:new Set(result.eligible.map(c.read)),
    automaticDetach:result.automaticDetach === null ? undefined : c.read(result.automaticDetach)
  };
}

export type GraphEdit =
  | {type:"connect";source:string;target:string}
  | {type:"reparent";node:string;parent:string|null}
  | {type:"addChild";parent:string;child:string}
  | {type:"removeNode";node:string}
  | {type:"disconnect";edge:string};
export type Rejection = "missing_node" | "self" | "descendant" | "edge_limit" | "node_limit" | "last_node" | "duplicate" | "missing_edge";

export function planEdit(nodes: readonly Vertex[], edges: readonly Link[], edit: GraphEdit) {
  const c = encode(nodes,edges);
  const intent = Object.fromEntries(Object.entries(edit).map(([key,value])=>
    [key,key==="type" || value===null ? value : c.intern(value)]));
  const result = invoke<{
    removeEdges:number[];removeNode:number|null;addEdge:[number,number]|null;reason:Rejection|null;
  }>({edit:{graph:c.graph,intent}});
  return {
    removeEdges:new Set(result.removeEdges),
    removeNode:result.removeNode === null ? undefined : c.read(result.removeNode),
    addEdge:result.addEdge && {source:c.read(result.addEdge[0]),target:c.read(result.addEdge[1])},
    reason:result.reason ?? undefined
  };
}
