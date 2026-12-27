import {FileText} from "lucide-react";
import {memo} from "react";
import {CanvasProjectPreview} from "../../CanvasProjectPreview";
import {t,useUiLanguage} from "../../i18n";
import type {Entry} from "./space";

export const FilePreview=memo(function FilePreview({file}:{file:Entry}){
  useUiLanguage();
  const preview=file.preview;
  if(!preview&&file.nodes)return <span className="canvas-project-preview cg-structure cg-placeholder">
    <FileText size={22}/>{t("打开后生成缩略图")}
  </span>;
  return <CanvasProjectPreview file={{labels:!!file.previewTitles}}
    canvas={{title:file.title,node_count:file.nodes,preview_edges:preview?.edges.map(([a,b,directed])=>({source:String(a),target:String(b),directed}))??[],
      preview_nodes:(preview?.nodes??[]).map(([x,y,width,height],i)=>({
        x,y,width,height,id:String(i),type:"note",drawing:file.previewDrawings?.[i]??undefined,title:file.previewTitles?.[i]??""
      }))}}/>;
});
