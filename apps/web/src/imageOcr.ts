import { api, session } from "./api";
import { t } from "./i18n";
import { validImageText, type CanvasImageText } from "./canvasImageText";

let queue: Promise<unknown> = Promise.resolve();

export function recognizeImageText(source: string, signal: AbortSignal): Promise<CanvasImageText> {
  const owner=session.token;
  const task=queue.catch(()=>{}).then(async()=>{
    signal.throwIfAborted();
    if(owner!==session.token)throw new Error(t("登录状态已变化，请重新识别"));
    const controller=new AbortController();
    const abort=()=>controller.abort(signal.reason);
    const sessionChanged=()=>{if(owner!==session.token)controller.abort(new Error(t("登录状态已变化，请重新识别")));};
    signal.addEventListener("abort",abort,{once:true});
    window.addEventListener("storage",sessionChanged);
    const timeout=window.setTimeout(()=>controller.abort(new Error(t("识别时间较长，请重试或裁出较小的区域"))),120000);
    const stopped=new Promise<never>((_,reject)=>controller.signal.addEventListener("abort",()=>reject(controller.signal.reason),{once:true}));
    try {
      return await Promise.race([stopped,(async()=>{
        const image=new Image();
        if(/^https?:/i.test(source))image.crossOrigin="anonymous";
        image.src=source;
        try {await image.decode();} catch {throw new Error(t("图片无法读取，请下载原图后重新添加到画布"));}
        controller.signal.throwIfAborted();
        if(image.naturalWidth*image.naturalHeight>30_000_000 || Math.max(image.naturalWidth,image.naturalHeight)>60000)
          throw new Error(t("图片过大，请裁出需要识别的部分"));
        // Preserve original resolution and the orientation visible in the canvas.
        const canvas=document.createElement("canvas");
        canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
        const ctx=canvas.getContext("2d")!;
        ctx.fillStyle="white";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0);
        const encode=(type:string,quality?:number)=>new Promise<Blob>((resolve,reject)=>{
          try {canvas.toBlob(blob=>blob?resolve(blob):reject(new Error(t("图片无法读取，请下载原图后重新添加到画布"))),type,quality);}
          catch {reject(new Error(t("图片无法读取，请下载原图后重新添加到画布")));}
        });
        let blob:Blob;
        try {
          blob=await encode("image/png");
          if(blob.size>12*1024*1024)blob=await encode("image/jpeg",.95);
        }finally{canvas.width=1;canvas.height=1;}
        if(blob.size>12*1024*1024)throw new Error(t("图片过大，请裁出需要识别的部分"));
        controller.signal.throwIfAborted();
        sessionChanged();controller.signal.throwIfAborted();
        const result=await api<CanvasImageText>("/image-text",{method:"POST",headers:{"content-type":"application/octet-stream"},body:blob,signal:controller.signal});
        sessionChanged();controller.signal.throwIfAborted();
        if(!validImageText(result))throw new Error(t("识别结果无法读取，请重试"));
        return result;
      })()]);
    }finally{
      window.clearTimeout(timeout);signal.removeEventListener("abort",abort);window.removeEventListener("storage",sessionChanged);
    }
  });
  queue=task.catch(()=>{});
  return task;
}
