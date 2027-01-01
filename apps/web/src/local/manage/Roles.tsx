import {lazy,Suspense,useEffect,useState} from "react";
import {accountModuleSchema,type AccountModule} from "@co-growth/contracts/settings";
import {t} from "../../i18n";
import {Status} from "./controls";
import {useRemote,type Location} from "./service";

// The user's device profile determines whether there is a visible launcher.
// A second, password-authenticated read must grant the requested module.
// No restricted panel or data query mounts before the grant arrives.
const Statistics=lazy(()=>import("./Statistics"));
const Queue=lazy(()=>import("./Review"));
const Inbox=lazy(()=>import("./Inbox"));
const Staff=lazy(()=>import("./Staff"));
type Panel=AccountModule["panels"][number];
function View({panel}:{panel:Panel}){
  switch(panel.kind){
    case "metrics":return <Statistics panel={panel}/>;
    case "queue":return <Queue writable={panel.writable}/>;
    case "feedback":return <Inbox writable={panel.writable}/>;
    case "staff":case "credentials":return panel.writable?<Staff credentials={panel.kind==="credentials"}/>:null;
  }
}
export default function Roles({route}:{route:Location}){
  const response=useRemote<unknown>(route.page==="developer"?"developerModule":"managementModule");
  const module=accountModuleSchema.safeParse(response.data).data;
  const [index,select]=useState(0);
  const reload=response.reload;
  useEffect(()=>{
    const check=()=>{if(!document.hidden)reload();};
    document.addEventListener("visibilitychange",check);
    return()=>document.removeEventListener("visibilitychange",check);
  },[reload]);
  if(response.error||response.busy)return <Status error={response.error} busy={response.busy} reload={reload}/>;
  if(module?.role!==route.page)return <p role="alert">{t("当前账号无权执行这项操作。")}</p>;
  const panel=module.panels[index]??module.panels[0];
  return <>
    <nav className="mg-tabs">
      {module.panels.map((p,i)=><button key={p.kind} aria-pressed={panel.kind===p.kind} onClick={()=>select(i)}>{t(p.title)}</button>)}
    </nav>
    <Suspense fallback={<Status busy reload={reload}/>}><View key={panel.kind} panel={panel}/></Suspense>
  </>;
}
