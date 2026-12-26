import { checkRevision, partitionGraph } from "@co-growth/information-core";
import type { GraphTransport, LinkedGraph, LinkedGraphKind, LinkedGraphSummary, Submission } from "../linked-data";
import { withRelationDirection } from "../../graphRelation";

type RecordInfo = LinkedGraph | LinkedGraphSummary;
type Scope = {
  workspace: {id:string;role:string;type:string};
  kind: LinkedGraphKind;
  transport: GraphTransport;
  active: () => boolean;
  signal: () => AbortSignal | undefined;
  // Publish a successful revision immediately, even when a following
  // collection or import fails. Retrying must reuse that revision.
  committed: (graph:LinkedGraph) => void;
};

function retainPositions(graph:LinkedGraph, previous:LinkedGraph): LinkedGraph {
  const positions = new Map(previous.nodes.map(n=>[n.id,n]));
  return {...graph,nodes:graph.nodes.map(node=>{
    const pos = positions.get(node.id);
    return pos ? {...node,x:pos.x,y:pos.y} : node;
  })};
}

export function createLinkedSession(scope:Scope) {
  const {workspace,transport} = scope;
  const versions = new Map<string,number>();
  let writing = false;

  function current(signal?:AbortSignal) {
    if (!scope.active() || signal?.aborted) throw new Error("authentication_required");
  }
  function scoped(item:RecordInfo) {
    if ((item.team_id && item.team_id !== workspace.id) || item.kind !== scope.kind) {
      throw new Error("linked_graph_not_found");
    }
  }
  function observe(item:RecordInfo) {
    scoped(item);
    versions.set(item.id,Math.max(versions.get(item.id) ?? 0,item.version));
  }
  function assertWritable(item?:RecordInfo) {
    if (workspace.role === "viewer") throw new Error("linked_graph_read_only");
    if (!item) return;
    scoped(item);
    const error = checkRevision({
      workspace:workspace.id,object:{kind:"graph",id:item.id,teamId:item.team_id},
      version:item.version,currentVersion:versions.get(item.id) ?? item.version,editable:item.permission !== "viewer"
    });
    if (error) throw new Error("linked_graph_"+error);
  }
  async function exclusive<T>(run:(signal?:AbortSignal)=>Promise<T>):Promise<T> {
    const signal = scope.signal();
    current(signal);
    if (writing) throw new Error("linked_graph_busy");
    writing = true;
    try {
      const result = await run(signal);
      current(signal);
      return result;
    } finally { writing=false; }
  }
  function accept(graph:LinkedGraph, original:RecordInfo|undefined, signal?:AbortSignal) {
    current(signal);
    scoped(graph);
    if (original && graph.id !== original.id) throw new Error("linked_graph_not_found");
    if (graph.version < (versions.get(graph.id) ?? original?.version ?? 0)) throw new Error("linked_graph_version_conflict");
    observe(graph);
    return graph;
  }
  async function submit(body:Submission, original:RecordInfo|undefined, signal?:AbortSignal) {
    assertWritable(original);
    if (body.team_id !== workspace.id || body.kind !== scope.kind) throw new Error("linked_graph_not_found");
    const {invalid} = partitionGraph(body.nodes,body.edges);
    if (invalid) throw new Error("linked_graph_"+invalid);
    if (!body.title.trim() || body.nodes.some(n=>!n.title.trim() || !n.content.trim())) throw new Error("linked_graph_incomplete");
    const payload = original ? {...body,expected_version:original.version} : body;
    const {graph} = await transport.submit(payload,original?.id,signal);
    return accept(graph,original,signal);
  }
  async function save(graph:LinkedGraph, signal?:AbortSignal) {
    const saved = await submit({
      title:graph.title,team_id:workspace.id,kind:graph.kind,nodes:graph.nodes,
      edges:graph.edges.map(withRelationDirection),source:graph.source,classification_feedback:{}
    },graph,signal);
    scope.committed(saved);
    return saved;
  }

  return {
    observe,
    submit:(body:Submission,original?:RecordInfo)=>exclusive(signal=>submit(body,original,signal)),
    save:(graph:LinkedGraph)=>exclusive(signal=>save(graph,signal)),
    remove:(item:RecordInfo)=>exclusive(async signal=>{
      assertWritable(item);
      if (item.can_delete === false) throw new Error("linked_graph_read_only");
      await transport.remove(item.id,item.version,signal);
      versions.delete(item.id);
    }),
    copy:(id:string, teamId:string, requestId:string, dirty?:LinkedGraph)=>exclusive(async signal=>{
      if (dirty) {
        if (dirty.id !== id) throw new Error("linked_graph_not_found");
        await save(dirty,signal);
      }
      current(signal);
      await transport.copy(id,workspace.type==="organization",teamId,requestId,signal);
    }),
    collect:(graph:LinkedGraph, dirty:boolean)=>exclusive(async signal=>{
      assertWritable(graph);
      const target = dirty ? await save(graph,signal) : graph;
      current(signal);
      const result = await transport.collect(target.id,target.version,signal);
      const saved = retainPositions(accept(result.graph,target,signal),target);
      scope.committed(saved);
      return {graph:saved,cardIds:result.card_ids};
    }),
    importCanvas:(graph:LinkedGraph,dirty:boolean,project:string)=>exclusive(async signal=>{
      assertWritable(graph);
      if (!project) throw new Error("linked_graph_workspace_canvas_required");
      const target = dirty ? await save(graph,signal) : graph;
      current(signal);
      const result = await transport.importCanvas(target.id,target.version,project,signal);
      if (result.project_id !== project) throw new Error("linked_graph_workspace_canvas_required");
      const saved = retainPositions(accept(result.graph,target,signal),target);
      scope.committed(saved);
      return {graph:saved,project:result.project_id};
    })
  };
}
