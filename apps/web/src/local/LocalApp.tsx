import {ArrowUpRight,Cloud,HardDrive,LoaderCircle,Sprout} from "lucide-react";
import {useAccount} from "./useAccount";
import {Workbench} from "./Workbench";
import "./account.css";

export function LocalApp(){
  const a=useAccount();
  if(a.page==="work")return <Workbench key={a.device?.id||"guest"} account={a}/>;
  return <main className="lc-entry-page">
    <section aria-live="polite">
      <header><Sprout size={24}/> Co-Growth <span>本地版</span></header>
      {a.page==="welcome"?<>
        <h1>打开工作台</h1>
        <p>免登录和账号使用各自的资料库。你也可以稍后在基础设置中登录。</p>
        <button className="lc-choice-login" onClick={a.guest} disabled={a.busy} aria-label="暂不登录，直接使用">
          <HardDrive size={21}/><span>暂不登录，直接使用<small>读取本机库，离线就能编辑</small></span>
        </button>
        <button className="lc-choice-login lc-connect" onClick={()=>void a.login()} disabled={a.busy} aria-label="登录并同步">
          <Cloud size={21}/><span>{a.busy?"正在连接…":"登录并同步"}<small>在网页上确认账号，授权离线使用</small></span>
        </button>
      </>:a.page==="authorizing"&&a.pair?<>
        <h1>在网页上确认登录</h1>
        <p>打开网页，核对以下确认码和登录账号。勾选同步后，个人空间会保存到这台电脑。</p>
        <strong className="lc-pair">{a.pair.code}</strong>
        <small>确认码有效至 {new Date(a.pair.expires).toLocaleTimeString()}。确认后请回到这里。</small>
        <a className="lc-choice-login lc-connect" href={a.pair.url} rel="noopener noreferrer" target="_blank">打开网页登录 <ArrowUpRight size={17}/></a>
        <button className="lc-plain" onClick={()=>void a.cancel()} disabled={a.busy}>取消登录</button>
      </>:a.page==="locked"?<h1>请重新打开本地版</h1>:<>
        <h1>{a.page==="initial"&&a.device?.personal?"正在同步个人空间":"正在打开本机库"}</h1>
        <LoaderCircle className="lc-loading" size={21}/>
        {a.page==="initial"&&<button className="lc-plain" onClick={a.skip}>先使用本机内容</button>}
      </>}
      {a.notice&&<p className="lc-entry-note">{a.notice}</p>}
    </section>
  </main>;
}
