import {Blocks,CloudOff,RefreshCw} from "lucide-react";
import type {AccountControls} from "../useAccount";
import {Connection} from "./service";
import {names,type OnlinePanel} from "./features";
import {Consent} from "./Consent";
import {Friends} from "./Friends";
import {KnowledgeQA} from "./KnowledgeQA";
import {Traces} from "./Traces";
import {Recycle} from "./Recycle";
import "./online.css";

const pages={friends:Friends,"knowledge-qa":KnowledgeQA,traces:Traces,recycle:Recycle};
const captions={friends:"FRIENDS","knowledge-qa":"PERSONAL Q&A",traces:"TRACES",recycle:"RECYCLE"};
type Props={panel:OnlinePanel;account:AccountControls;enabled:boolean;configure:()=>void};
export function OnlineSection({panel,account,enabled,configure}:Props){
  const Page=pages[panel];
  return <section className="lc-online page-enter" aria-label={names[panel]}>
    <header className="section-title">
      <div><span className="eyebrow">{captions[panel]}</span><h2>{names[panel]}</h2></div>
      <button className="secondary-button inline" onClick={configure}><Blocks size={15}/>构建空间</button>
    </header>
    {!enabled?<p role="status">这项功能已停用，可以在构建空间恢复。</p>:<>
      {account.offline&&<div className="lc-net-status" role="status"><CloudOff size={17}/>
        {account.manualOffline?"已设为离线，切回在线后可以继续。":"已离线，联网后可以继续。"}未发送的内容不会自动提交。
        <button className="lc-text" onClick={()=>void account.setManualOffline(false)} disabled={account.syncing||account.changingMode}><RefreshCw size={14}/>{account.manualOffline?"切回在线":"重新连接"}</button>
      </div>}
      {!account.onlineAccess?<Consent account={account}/>:<Connection.Provider value={account}>
        <fieldset disabled={account.offline} className="lc-net-field"><Page/></fieldset>
      </Connection.Provider>}
    </>}
  </section>;
}
