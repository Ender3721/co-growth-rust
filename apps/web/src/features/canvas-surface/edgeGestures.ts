import type {Edge,Node,ReactFlowProps} from "@xyflow/react";

type Actions<E extends Edge>={
  inspect:(key:string)=>void;
  detach:(edge:E)=>void;
  replace:(edge:E,source:string)=>void;
};
type Handlers<E extends Edge>=Pick<ReactFlowProps<Node,E>,
  "onEdgeClick"|"onEdgeContextMenu"|"onReconnect"|"onReconnectEnd">;

/** The canvas only translates input. Hosts decide whether a given edge is
 * adjustable and how to preview the operation. An invalid drop is a no-op. */
export function edgeGestures<E extends Edge>(actions:Actions<E>):Handlers<E>{
  return {
    onEdgeClick:(_,e)=>actions.inspect(e.id),
    onEdgeContextMenu:(event,e)=>{event.preventDefault();actions.inspect(e.id);},
    onReconnect:(e,c)=>{if(c.source!==e.source)actions.replace(e,c.source);},
    onReconnectEnd:(event,e,_,state)=>{
      if(event.type!=="mouseup"||state.isValid||state.toHandle)return;
      if(event.target instanceof Element&&event.target.matches(".react-flow__pane"))actions.detach(e);
    }
  };
}
export function openEdgeWithKey(key:string,inspect:(id:string)=>void):Edge["domAttributes"]{
  return {onKeyDown:event=>{
    if(["Enter"," ","ContextMenu"].includes(event.key)||event.shiftKey&&event.key==="F10"){
      event.preventDefault();event.stopPropagation();inspect(key);
    }
  }};
}
