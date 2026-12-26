import type { GraphSnapshot } from "./edit";

// Store structure only from the user's perspective. Undoing a connection
// must keep any text, attribution or media edited after the connection.
export function createHistory() {
  const past:GraphSnapshot[] = [], future:GraphSnapshot[] = [];
  function step(from:GraphSnapshot[], to:GraphSnapshot[], current:GraphSnapshot): GraphSnapshot | undefined {
    const snapshot = from.pop();
    if (!snapshot) return;
    to.push(current);
    const latest = new Map(current.nodes.map(n=>[n.id,n]));
    const nodes = snapshot.nodes.map(n=>({...n,...latest.get(n.id),x:n.x,y:n.y}));
    return {nodes,edges:snapshot.edges};
  }
  return {
    remember(before:GraphSnapshot) {
      if (past.length===30) past.shift();
      past.push(before);
      future.length=0;
    },
    get canUndo(){ return past.length>0; },
    get canRedo(){ return future.length>0; },
    undo:(current:GraphSnapshot)=>step(past,future,current),
    redo:(current:GraphSnapshot)=>step(future,past,current),
  };
}
