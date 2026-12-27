import {graphThumbnail} from "@co-growth/information-core";
import type {DocumentData} from "./document";

// Coordinates are independent of the current viewport. Only the file's saved
// cards and links reach the device catalogue. Envelopes aren't extra cards.
export type Geometry={
  nodes:[x:number,y:number,width:number,height:number][];
  edges:[source:number,target:number,directed:boolean][];
};
// Kept separate from the shared device catalogue, in the current local library only.
export function documentPreview({detail,graph}:DocumentData) {
  const {preview_nodes:cards,preview_edges:links}=graphThumbnail(detail.nodes.filter(n=>graph.nodes.has(n.id)),detail.edges);
  const index=new Map(cards.map((n,i)=>[n.id,i]));
  const preview:Geometry={
    nodes:cards.map(n=>[n.x,n.y,n.width,n.height]),
    edges:links.map(e=>[index.get(e.source)!,index.get(e.target)!,e.directed!==false])
  };
  return {preview,previewTitles:cards.map(n=>n.title),
    previewDrawings:cards.some(n=>n.drawing)?cards.map(n=>n.drawing??null):undefined};
}
