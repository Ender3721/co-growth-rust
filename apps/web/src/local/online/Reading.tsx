import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

// Only display text from the account. A link, a remote image or embedded HTML
// in a public post must never initiate a request with this local session.
export function Reading({body}:{body:string}){
  return <div className="lc-net-reading"><ReactMarkdown skipHtml remarkPlugins={[remarkGfm]}
    components={{a:({children})=><span>{children}</span>,img:({alt})=><span>{alt||"图片请在网页版查看"}</span>}}>
    {body}
  </ReactMarkdown></div>;
}
