import type {TransferProgress} from "./useAccount";
import "./sync-progress.css";

const phases={checking:"正在核对登录",upload:"上传本机改动",comparing:"正在比对个人空间",
  download:"下载到本机",favorites:"更新收藏",finishing:"正在核对同步结果"};
export function SyncProgress({progress,compact=false}:{progress?:TransferProgress;compact?:boolean}){
  const title=phases[progress?.stage??"checking"];
  const total=progress?.total??0;
  const done=progress?.completed??0;
  const downloaded=progress?.downloaded??0;
  const detail=total>0?done.toLocaleString()+" / "+total.toLocaleString():"";
  return <div className={"lc-transfer"+(compact?" lc-transfer-compact":"")} role="status">
    <div className="lc-transfer-phase"><span>{title}</span>{detail&&<strong>{detail}</strong>}</div>
    <progress aria-label={title} max={total||1} value={total?done:undefined}/>
    {!compact&&<p>{downloaded?downloaded.toLocaleString()+" 项已保存到本机":"可先进入工作台，内容同步后会自动显示"}
      {!!progress?.skipped&&" · 已跳过 "+progress.skipped+" 项"}</p>}
  </div>;
}
