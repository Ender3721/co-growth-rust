import {t} from "./i18n";

// Used for choosing file UI only. Authorization remains in the Rust service.
export const nativePlatform=typeof navigator!=="undefined"&&
  /\bCoGrowthLocal\/(Android|iOS|macOS)\b/.exec(navigator.userAgent)?.[1];

const failed=()=>Error(t("无法导出文件，请检查存储空间和文件权限。"));
let channel:MessagePort|undefined;
let transfer:{blob:Blob;offset:number;resolve:(saved:boolean)=>void;reject:(error:Error)=>void}|undefined;

if(nativePlatform==="Android"&&typeof window!=="undefined"){
  window.addEventListener("message",event=>{
    // The host transfers a dedicated, origin-bound port after the local page
    // has loaded. A page or frame cannot replace it with window.postMessage.
    if(event.source||event.data!=="cg-export-v1"||event.ports.length!==1)return;
    channel?.close();
    transfer?.reject(failed());
    transfer=undefined;
    const port=channel=event.ports[0];
    port.onmessage=async ({data})=>{
      const current=transfer;
      if(!current||channel!==port)return;
      if(data==="more"){
        try{
          const slice=current.blob.slice(current.offset,current.offset+48*1024);
          if(!slice.size)throw failed();
          const bytes=new Uint8Array(await slice.arrayBuffer());
          if(transfer!==current||channel!==port)return;
          current.offset+=bytes.length;
          port.postMessage("data:"+btoa(String.fromCharCode(...bytes)));
        }catch{
          port.postMessage("abort");
        }
      }else{
        transfer=undefined;
        if(data==="saved"&&current.offset===current.blob.size)current.resolve(true);
        else if(data==="cancel")current.resolve(false);
        else current.reject(failed());
      }
    };
  });
}

export async function downloadFile(blob:Blob,name:string):Promise<boolean>{
  if(nativePlatform==="Android"){
    const port=channel;
    if(!port||transfer||blob.size>64*1024*1024)throw failed();
    return new Promise((resolve,reject)=>{
      transfer={blob,offset:0,resolve,reject};
      try{port.postMessage("begin:"+blob.size+":"+name);}
      catch{transfer=undefined;reject(failed());}
    });
  }
  const url=URL.createObjectURL(blob),link=document.createElement("a");
  try{
    link.href=url;
    link.download=name;
    document.body.append(link);
    link.click();
    return true;
  }finally{
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
}
