import { Fragment, memo, useContext, useEffect, useMemo, useRef, useState } from "react";
import { LoaderCircle, ScanText } from "lucide-react";
import { CanvasImageTextContext } from "./CanvasImageTextContext";
import { imageLayerText, imageTextKey, validImageText, type CanvasImageText } from "./canvasImageText";
import { t } from "./i18n";
import "./canvasImageText.css";

export function CanvasOcrImage({src,alt,width,onError}: {src:string;alt:string;width?:number;onError:()=>void}) {
  const context=useContext(CanvasImageTextContext);
  const key=useMemo(()=>imageTextKey(src),[src]);
  const candidate=context?.values[key];
  const value=useMemo(()=>validImageText(candidate)?candidate:undefined,[candidate]);
  const [busy,setBusy]=useState(false),[message,setMessage]=useState(""),[retry,setRetry]=useState(false);
  const [imageHeight,setImageHeight]=useState(0),[naturalWidth,setNaturalWidth]=useState<number>();
  const imageRef=useRef<HTMLImageElement>(null);
  const request=useRef<AbortController|null>(null);
  const automaticAttempt=useRef(false);
  const enabled=Boolean(context?.enabled);
  const current=useRef({context,key});current.current={context,key};
  useEffect(()=>()=>{request.current?.abort();},[key]);
  useEffect(()=>{
    const image=imageRef.current;
    if(!image)return;
    const measure=()=>setImageHeight(image.clientHeight);
    const observer=new ResizeObserver(measure);observer.observe(image);measure();
    return()=>observer.disconnect();
  },[key]);
  useEffect(()=>{
    if(!enabled){request.current?.abort();automaticAttempt.current=false;return;}
    if(!naturalWidth || value || busy || automaticAttempt.current)return;
    automaticAttempt.current=true;
    void recognize();
  },[enabled,key,naturalWidth,Boolean(value),busy]);

  async function recognize() {
    if(!context?.enabled || request.current)return;
    const controller=new AbortController();request.current=controller;setBusy(true);setMessage("");setRetry(false);
    try {
      const {recognizeImageText}=await import("./imageOcr");
      const result=await recognizeImageText(src,controller.signal);
      if(controller.signal.aborted || current.current.key!==key || !current.current.context?.enabled)return;
      current.current.context.onRecognized(key,result);
    } catch(error) {
      if(!controller.signal.aborted && current.current.key===key){setMessage(error instanceof Error ? error.message : String(error));setRetry(true);}
    } finally {if(request.current===controller){request.current=null;setBusy(false);}}
  }
  return <span className="canvas-ocr-image" data-canvas-selection-isolate="">
    {enabled && (busy || retry || message) && <span className="image-ocr-tools nodrag nopan" contentEditable={false}
      onPointerDown={event=>event.stopPropagation()} onMouseUp={event=>event.stopPropagation()}>
      {busy ? <><span role="status"><LoaderCircle className="spin" size={13}/>{t("正在识别…")}</span>
        <button type="button" onClick={()=>{request.current?.abort();setRetry(true);}}>{t("取消")}</button></>
        : retry && <button type="button" onClick={recognize}><ScanText size={13}/>{t("重试识别")}</button>}
      {message && <span role="status">{message}</span>}
    </span>}
    <span className="image-ocr-stage" style={{width:width?`${width}%`:naturalWidth}}>
      <img ref={imageRef} className="inline-attachment-image" src={src} alt={alt} loading="lazy" onLoad={event=>setNaturalWidth(event.currentTarget.naturalWidth)} onError={onError}/>
      {value && imageHeight>0 && <ImageTextLayer value={value} imageKey={key} height={imageHeight}/>}
    </span>
  </span>;
}

const ImageTextLayer = memo(function ImageTextLayer({value, imageKey, height}: {value: CanvasImageText; imageKey: string; height: number}) {
  return <span ref={layer => { if (layer) imageLayerText.set(layer, value); }}
    className="image-ocr-text nodrag nopan nowheel" data-canvas-selection-content="" data-canvas-image-text={imageKey}
    onPointerDown={event=>event.stopPropagation()} onDoubleClick={event=>event.stopPropagation()}>
    {value.chars.map((c,index)=><Fragment key={index}>{value.text.slice(index?value.chars[index-1].end:0,c.start)}<span data-image-char=""
      data-image-start={c.start} data-image-end={c.end} style={{left:`${c.x*100}%`,top:`${c.y*100}%`,width:`${c.w*100}%`,height:`${c.h*100}%`,fontSize:c.h*height}}>{c.text}</span></Fragment>)}
  </span>;
});
