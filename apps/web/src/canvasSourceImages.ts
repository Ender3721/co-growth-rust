import { fromMarkdown } from "mdast-util-from-markdown";
import { CHAT_IMAGE_SOURCE_MAX_BYTES, prepareSourceChatImage, type ChatImage } from "./chatImages";
import { canvasRequestImageError } from "./canvasChatImages";
import type { CanvasNode } from "./types";

type SourceImage = { name: string; url: string };

/** Historical text can mention an image, but must not smuggle its URL/data back. */
export function canvasImageContextText(text:string):string {
  const tree=fromMarkdown(text),edits:{start:number;end:number;text:string}[]=[],references=new Set<string>();
  const visit=(node:any)=>{
    if(node.type==="image"||node.type==="imageReference"){
      edits.push({start:node.position.start.offset,end:node.position.end.offset,text:node.alt?`[图片：${node.alt}]`:"[图片]"});
      if(node.identifier)references.add(node.identifier);
    }
    node.children?.forEach(visit);
  };
  visit(tree);
  for(const node of tree.children)if(node.type==="definition"&&references.has(node.identifier))edits.push({start:node.position!.start.offset!,end:node.position!.end.offset!,text:""});
  for(const edit of edits.sort((a,b)=>b.start-a.start))text=text.slice(0,edit.start)+edit.text+text.slice(edit.end);
  return text;
}

/** Selection never grants access to images on ancestors or other branches. */
export function canvasImageSourceNodes(nodeId: string, nodes: readonly CanvasNode[]) {
  const node=nodes.find(node=>node.id===nodeId);
  return node ? [node] : [];
}

export function canvasImageSourceFingerprint(nodeId: string, nodes: readonly CanvasNode[]) {
  return JSON.stringify(canvasImageSourceNodes(nodeId, nodes).map(({ id, type, title, content, parentNodeId, media, generation }) =>
    ({ id, type, title, content, parentNodeId, media, generation })));
}

export function canvasSourceImages(nodeId: string, nodes: readonly CanvasNode[], includePastInputs = true): SourceImage[] {
  const result: SourceImage[] = [], seen = new Set<string>();
  const add = (name: string, url: string) => {
    if (!url) throw new Error(`图片“${name || "图片附件"}”已缺失，请重新添加原图后重试`);
    if (!seen.has(url)) { seen.add(url); result.push({ name: (name || "卡片图片").slice(0, 200), url }); }
  };
  for (const node of canvasImageSourceNodes(nodeId, nodes)) {
    const media = node.media || [];
    const pastInputs = new Set(media.filter(item=>item.kind==="image"&&item.aiInput===true).map(item=>item.url));
    const tree = fromMarkdown(node.content);
    const definitions = new Map<string, string>();
    type AstNode = { type: string; url?: string; identifier?: string; alt?: string | null; children?: AstNode[] };
    const walk = (item: AstNode, visit: (item: AstNode) => void) => { visit(item); item.children?.forEach(child => walk(child, visit)); };
    walk(tree, item => { if (item.type === "definition" && item.identifier && item.url && !definitions.has(item.identifier)) definitions.set(item.identifier, item.url); });
    walk(tree, item => {
      if (item.type !== "image" && item.type !== "imageReference") return;
      let url = item.url || definitions.get(item.identifier || "") || "";
      let name = item.alt || "卡片图片";
      if (url.startsWith("attachment:")) {
        let id = "";
        try { id = decodeURIComponent(url.slice(11)); } catch { /* Report the unresolved image below. */ }
        const attachment = media.find(value => value.id === id && value.kind === "image");
        url = attachment?.url || ""; name = attachment?.fileName || name;
      }
      if(includePastInputs || !pastInputs.has(url))add(name, url);
    });
    for (const item of media) if (item.kind === "image" && (includePastInputs || item.aiInput!==true)) add(item.fileName || item.title, item.url);
  }
  return result;
}

async function sourceFile(source: SourceImage, signal: AbortSignal): Promise<File> {
  if (source.url.startsWith("data:")) {
    if (source.url.length > Math.ceil(CHAT_IMAGE_SOURCE_MAX_BYTES / 3) * 4 + 100) throw new Error("原图片超过 12 MB，请裁剪所需区域后重试");
    const match = /^data:(image\/(?:png|jpeg|webp));base64,([A-Za-z0-9+/]+={0,2})$/.exec(source.url);
    if (!match) throw new Error("图片格式无法读取，请重新添加 PNG、JPEG 或 WebP 原图");
    const binary = atob(match[2]);
    if (btoa(binary) !== match[2]) throw new Error("图片数据不完整，请重新添加原图");
    return new File([Uint8Array.from(binary, char => char.charCodeAt(0))], source.name, { type: match[1] });
  }
  let url: URL;
  try { url = new URL(source.url); } catch { throw new Error("图片地址不可用，请下载原图并重新添加到卡片"); }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) throw new Error("图片地址不可用，请下载原图并重新添加到卡片");
  const response = await fetch(url.href, { signal, credentials: "omit", referrerPolicy: "no-referrer" });
  if (!response.ok || !response.body) throw new Error("图片链接无法读取，请检查访问权限，或下载原图并重新添加到卡片");
  const reader = response.body.getReader(), chunks: Uint8Array<ArrayBuffer>[] = [];
  let total = 0;
  try {
    if (Number(response.headers.get("content-length")) > CHAT_IMAGE_SOURCE_MAX_BYTES) throw new Error("原图片超过 12 MB，请裁剪所需区域后重试");
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > CHAT_IMAGE_SOURCE_MAX_BYTES) throw new Error("原图片超过 12 MB，请裁剪所需区域后重试");
      chunks.push(new Uint8Array(value));
    }
  } finally { await reader.cancel().catch(() => {}); }
  return new File(chunks, source.name, { type: (response.headers.get("content-type") || "").split(";")[0].trim().toLowerCase() });
}

/** Resolve all images atomically; never replace an unreadable image with its filename. */
export async function prepareCanvasSourceImages(sources: readonly SourceImage[], explicit: readonly ChatImage[], history: readonly ChatImage[], signal: AbortSignal) {
  const images = [...explicit], seen = new Set([...history, ...images].map(image => image.data_url));
  for (const source of sources) {
    signal.throwIfAborted();
    if (seen.has(source.url)) continue;
    let image: ChatImage;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    signal.addEventListener("abort", cancel, { once: true });
    const timer = setTimeout(cancel, 30000);
    try {
      image = await prepareSourceChatImage(await sourceFile(source, controller.signal));
      controller.signal.throwIfAborted();
    } catch (error) {
      signal.throwIfAborted();
      const reason = controller.signal.aborted ? "读取超时，请下载原图并重新添加后重试" : error instanceof TypeError ? "链接无法跨站读取，请下载原图并重新添加后重试" : (error as Error).message;
      throw new Error(`图片“${source.name}”：${reason}`);
    } finally { clearTimeout(timer); signal.removeEventListener("abort", cancel); }
    signal.throwIfAborted();
    if (seen.has(image.data_url)) continue;
    seen.add(image.data_url); images.push(image);
    const error = canvasRequestImageError({ images });
    if (error) throw new Error(error + "；请减少来源卡片中的图片或裁剪所需区域后重试，原图未修改");
  }
  return images;
}
