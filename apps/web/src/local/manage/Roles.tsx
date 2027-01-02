import {lazy,Suspense,useState} from "react";
import type {AccountModule} from "@co-growth/contracts/settings";
import {t} from "../../i18n";
import {Status} from "./controls";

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
export default function Roles({module,reload}:{module:AccountModule;reload:()=>void}){
  const [index,select]=useState(0);
  const panel=module.panels[index]??module.panels[0];
  return <>
    <nav className="mg-tabs">
      {module.panels.map((p,i)=><button key={p.kind} aria-pressed={panel.kind===p.kind} onClick={()=>select(i)}>{t(p.title)}</button>)}
    </nav>
    <Suspense fallback={<Status busy reload={reload}/>}><View key={panel.kind} panel={panel}/></Suspense>
  </>;
}
