import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {safeImageUrl} from "../../inlineImages";

// A public post must never initiate a request with this local session.
// Only use image bytes already included in the published snapshot.
type Media={kind:string;id:string;url:string;title?:string};
export function Reading({body,media=[]}:{body:string;media?:Media[]}){
  const images=new Map(media.filter(m=>m.kind==="image"&&/^data:image\//i.test(m.url))
    .map(m=>["attachment:"+encodeURIComponent(m.id),safeImageUrl(m.url)]));
  return <div className="lc-net-reading"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]}
    urlTransform={(url,key)=>key==="src"?images.get(url)||"":""}
    components={{a:({children})=><span>{children}</span>,img:({alt,src})=>src?<img src={src} loading="lazy" alt={alt||"图片"}/>:<span>{alt||"图片请在网页版查看"}</span>}}>
    {body}
  </ReactMarkdown></div>;
}
