import {t} from "../../i18n";
import {inflateSync,zipSync} from "fflate";

export const MAX_BYTES=32*1024*1024;
export const utf8=(value:string)=>new TextEncoder().encode(value);
export function text(data:Uint8Array){
  try{return new TextDecoder("utf-8",{fatal:true}).decode(data);}
  catch{throw Error(t("图文档的文字必须使用 UTF-8 编码。"));}
}
export async function digest(data:Uint8Array){
  const bytes=await crypto.subtle.digest("SHA-256",new Uint8Array(data));
  return Array.from(new Uint8Array(bytes),n=>n.toString(16).padStart(2,"0")).join("");
}
const table=Uint32Array.from({length:256},(_,n)=>{
  for(let k=0;k<8;k++)n=n&1?0xedb88320^(n>>>1):n>>>1;
  return n;
});
function crc32(data:Uint8Array){
  let crc=-1;
  for(const b of data)crc=table[(crc^b)&255]^(crc>>>8);
  return (crc^-1)>>>0;
}
function check(ok:unknown,message=t("图文档压缩包已损坏或不完整。")):asserts ok{
  if(!ok)throw Error(message);
}
// Read a bounded ZIP in memory. Never extract a pathname supplied by a document.
export function unpack(data:Uint8Array){
  check(data.length<=MAX_BYTES,t("图文档不能超过 32 MB。"));
  const v=new DataView(data.buffer,data.byteOffset,data.byteLength);
  const u16=(n:number)=>v.getUint16(n,true),u32=(n:number)=>v.getUint32(n,true);
  let end=data.length-22;
  while(end>=Math.max(0,data.length-65557)&&!(u32(end)===0x06054b50&&end+22+u16(end+20)===data.length))end--;
  check(end>=0&&u32(end)===0x06054b50,t("请打开 .cgraph 或 .cgraphx 压缩图文档，支持 CGraph/5-draft.1、5-draft.2 和 CGraphX/1-draft.1、1-draft.2。"));
  const count=u16(end+10);
  let p=u32(end+16),total=0;
  check(!u32(end+4)&&count===u16(end+8)&&count<=1024&&p+u32(end+12)===end);
  const files=new Map<string,Uint8Array>(),seen=new Set<string>();
  const ranges:[number,number][]=[];
  for(let i=0;i<count;i++){
    check(p+46<=end&&u32(p)===0x02014b50);
    const flags=u16(p+8),method=u16(p+10),crc=u32(p+16),size=u32(p+20),raw=u32(p+24),n=u16(p+28);
    const local=u32(p+42),name=text(data.subarray(p+46,p+46+n));
    check(!(flags&0x2041)&&[0,8].includes(method)&&!u16(p+34)&&(u32(p+38)>>>28)!==10,t("不支持加密、链接或特殊压缩方式。"));
    check(n>0&&n<=512&&!/[\\:\x00-\x1f]/.test(name)&&!name.replace(/\/$/,"").split("/").some(k=>!k||k==="."||k===".."),t("图文档中有无效路径。"));
    const canonical=name.normalize("NFC").toLowerCase();
    check(!seen.has(canonical),t("图文档中有重名文件。"));seen.add(canonical);
    check(local+30<=u32(end+16)&&u32(local)===0x04034b50&&u16(local+6)===flags&&u16(local+8)===method&&u16(local+26)===n);
    check(text(data.subarray(local+30,local+30+n))===name);
    const start=local+30+n+u16(local+28),stop=start+size;
    check(stop<=u32(end+16)&&!ranges.some(([a,b])=>a<stop&&local<b));ranges.push([local,stop]);
    total+=raw;
    check(total<=64*1024*1024&&raw<=MAX_BYTES&&(!name.endsWith("/")||!raw),t("图文档展开后过大或目录异常。"));
    const compressed=data.subarray(start,stop);
    const body=method===8?inflateSync(compressed,{out:new Uint8Array(raw+1)}):compressed;
    check(body.length===raw&&crc32(body)===crc,t("图文档中的文件校验失败。"));
    if(!name.endsWith("/"))files.set(name,body);
    p+=46+n+u16(p+30)+u16(p+32);
  }
  check(p===end&&files.has("graph.txt"),t("图文档缺少 graph.txt。"));
  return files;
}
export function pack(files:Map<string,Uint8Array>){
  const entries:Record<string,Uint8Array>=Object.create(null);
  for(const [key,value] of files){
    check(!["__proto__","constructor","prototype"].includes(key));entries[key]=value;
  }
  const data=zipSync(entries,{level:5});
  const checkFiles=unpack(data);
  check(checkFiles.size===files.size);
  for(const [key,body] of files){
    const saved=checkFiles.get(key);
    check(saved&&body.length===saved.length&&body.every((b,i)=>b===saved[i]),t("图文档校验失败，未写入。"));
  }
  return data;
}
