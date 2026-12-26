// The runtime resolves real dependencies. The workbench controls whether an
// unavailable operation is shown, independently of installation or wiring.
export type Availability="available"|"offline"|"hidden";
export function moduleAvailability(loaded:(id:string)=>boolean,network:readonly string[],offline:boolean,hideOffline:boolean){
  const needsCloud=new Set(offline?network:[]);
  const state=(id:string):Availability=>{
    if(!loaded(id))return "hidden";
    if(!needsCloud.has(id))return "available";
    return hideOffline?"hidden":"offline";
  };
  return {state,visible:(id:string)=>state(id)!=="hidden",usable:(id:string)=>state(id)==="available"};
}
export function OfflineLabel(){
  return <span className="lc-offline-tag" title="恢复联网后可用">离线</span>;
}
