import { invoke } from "./bridge.js";

export type ObjectReference = { kind:"card"|"graph"|"canvas";id:string;teamId?:string;library?:true;nodeId?:string };
export type Placement = {node:string;source?:string;collection?:string;personal?:string};
export type TextReference = {node:string|null;target:ObjectReference};
export type ObjectRelation =
  | {kind:"contains";node:string;component:number|null}
  | {kind:"source"|"collectedAs";node:string;card:string}
  | ({kind:"reference";index:number} & TextReference);

export type ObjectSnapshot = {
  owner:ObjectReference;
  placements:Placement[];
  groups:string[][];
  references:TextReference[];
};
export type ObjectProjection = {
  owner:ObjectReference;
  relations:ObjectRelation[];
  collected:number;
  uniqueSources:number;
};

export function projectObjects(snapshot: ObjectSnapshot) {
  return invoke<ObjectProjection>({project:snapshot});
}

export function parseObjectReference(href: string, base: string): ObjectReference | null {
  if (!href) return null;
  let url: URL;
  try {
    const origin = new URL(base);
    url = new URL(href,origin);
    if (url.origin !== origin.origin || !url.hash || url.hash.length > 72) return null;
  } catch { return null; }
  const target = invoke<ObjectReference | null>({reference:{hash:url.hash,team:url.searchParams.get("team_id")}});
  return target ? {...target,teamId:target.teamId,...(target.teamId && url.searchParams.get("object")==="1" ? {library:true as const} : {})} : null;
}

export type Revision = {
  workspace:string;object:ObjectReference;version:number;currentVersion:number;editable:boolean;
};
export function checkRevision(input: Revision) {
  if (![input.version,input.currentVersion].every(v=>Number.isSafeInteger(v) && v >= 0)) return "version_conflict" as const;
  return invoke<"wrong_space"|"read_only"|"version_conflict"|null>({checkRevision:input});
}
