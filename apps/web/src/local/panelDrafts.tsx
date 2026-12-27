import {useLayoutEffect,useState} from "react";
import {t} from "../i18n";
import type {Row} from "./review";
import type {Conversation} from "./useConversation";
import type {Snippet} from "./Explain";
import "./panelDrafts.css";

export type Material={text:string;batch?:import("./batches").Batch;preview?:{key:string;first:number;rows:Row[]};material:boolean};
export type Questions={selection:Snippet;conversation:Conversation;join:boolean};
type Panels={generate:Material;explain:Questions};
export type DraftSlot<T>={read:()=>T|undefined;write:(next?:T)=>void};

// This object belongs to one mounted workbench. No browser storage, model
// settings, pending requests or outbound approvals travel with a draft.
export function usePanelDrafts(space:string,view?:string){
  const [storage]=useState(()=>new Map<string,Panels[keyof Panels]>());
  function slot<K extends keyof Panels>(tool:K):DraftSlot<Panels[K]>{
    const key=JSON.stringify([space,view,tool]);
    return {
      read:()=>view?storage.get(key) as Panels[K]|undefined:undefined,
      write:next=>{
        if(!view)return;
        if(next===undefined)storage.delete(key);
        else storage.set(key,next);
      }
    };
  }
  function leave(){
    return !storage.size||window.confirm(t("还有 {0} 份联图或问答草稿只保留在当前工作台。离开会丢失草稿，确定离开？",storage.size));
  }
  return {generate:slot("generate"),explain:slot("explain"),leave};
}

export function useKeepDraft<T>(slot:DraftSlot<T>,value:T|undefined){
  // Publish only committed React state. Unmounting a drawer keeps this value.
  useLayoutEffect(()=>{slot.write(value);},[slot,value]);
}

export function DraftStatus({restored,clear,disabled}:{restored:boolean;clear:()=>void;disabled:boolean}){
  return <div className="lc-kept">
    <small>{restored?t("已恢复本画布的草稿。离开工作台前请保存。"):t("收起后可在本画布继续。离开工作台前请保存。")}</small>
    <button disabled={disabled} onClick={()=>{
      if(window.confirm(t("放弃当前草稿并重新开始？已保存的卡片不受影响。")))clear();
    }}>{t("清空草稿")}</button>
  </div>;
}
