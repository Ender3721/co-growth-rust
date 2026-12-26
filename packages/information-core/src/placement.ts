import {invoke} from "./bridge.js";
import type {CanvasLink, ObjectStructure} from "./projection.js";

/** Serialized Rust placement values. Text and attachments stay in storage.
 * The engine only needs graph membership, offsets and wire endpoints. */
export type GroupUse = {graph:string; placement:string; member:string};
export type Pin = {
  card:string; added:number; x:number; y:number; group:GroupUse|null;
  attributes:Record<string,unknown>
};
export type Wire = {source:string;target:string;label:string;directed:boolean;member:string|null};
export type Sheet = {
  pins:Record<string,Pin>; edges:Record<string,Wire>; drawings:Record<string,unknown>
};
type Graph = {
  anchor:string;
  nodes:Record<string,Omit<ObjectStructure["nodes"][number],"id">>;
  edges:Record<string,Omit<ObjectStructure["edges"][number],"id">>;
};
export type GraphRevision = {
  id:string;version:number;created:number;title:string;graph:Graph;
  origins:{id:string;version:number}[]
};
export type PlacementChanges = {
  source:Record<string,string>;
  groups:{graph:string;anchor:string;nodes:string[];edges:string[];sources:string[]}[];
  revisions:GraphRevision[];
  aliases:[string,string][];
};

function operation<T>(seed:string,operation:object):T {
  const result=invoke<{Ok:T}|{Err:"missing"|"invalid"|"conflict"}>({placement:{seed,operation}});
  if ("Err" in result) throw Error("placement_"+result.Err);
  return result.Ok;
}
export function emptySheet():Sheet {
  return {pins:Object.create(null),edges:Object.create(null),drawings:Object.create(null)};
}
export function graphMembers(g:ObjectStructure):Graph {
  return {anchor:g.anchor,
    nodes:Object.fromEntries(g.nodes.map(({id,...node})=>[id,node])),
    edges:Object.fromEntries(g.edges.map(({id,...edge})=>[id,edge]))};
}
export function graphSnapshot(g:Graph):ObjectStructure {
  return {anchor:g.anchor,
    nodes:Object.entries(g.nodes).map(([id,n])=>({...n,id})),
    edges:Object.entries(g.edges).map(([id,e])=>({...e,id}))};
}
export function updatePlacements(seed:string,update:{
  history:Record<string,GraphRevision>; now:number; titles:Record<string,string>;
  before:Sheet; next:Sheet; edges:CanvasLink[]
}) {
  return operation<[Sheet,PlacementChanges]>(seed,{update});
}
export function propagatePlacements(seed:string, before:Sheet, edited:Sheet, other:Sheet, changes:PlacementChanges,current=false) {
  if (!changes.groups.length) return other;
  // GraphRevisions have already been stored. Propagation needs the member map only.
  return operation<Sheet>(seed,{apply:{before,edited,other,changes:{...changes,revisions:[]},current}});
}
export function projectOrganization(before:Sheet,edited:Sheet,other:Sheet) {
  return operation<Sheet>("layout",{organize:{before,edited,other}});
}
export function mountGraph(seed:string,sheet:Sheet,object:string,structure:ObjectStructure,
  placement:string,x:number,y:number,old:string[]=[]) {
  return operation<[Sheet,string]>(seed,{mount:{sheet,object,graph:graphMembers(structure),placement,x,y,old}});
}
