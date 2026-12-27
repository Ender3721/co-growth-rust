import {createContext,useContext,type ReactNode} from "react";

/** Read-only presentation slots. Coordinates follow the routed path, even when
 * text anchoring draws the path from the logical target toward its source. */
export type WireGeometry={id:string;source:string;target:string;path:string};
type Layer={card:(id:string)=>ReactNode;wire:(geometry:WireGeometry)=>ReactNode};
export const CanvasLayer=createContext<Layer|null>(null);
export function CardLayer({id}:{id:string}){
  return useContext(CanvasLayer)?.card(id)??null;
}
export function WireLayer(props:WireGeometry){
  return useContext(CanvasLayer)?.wire(props)??null;
}
