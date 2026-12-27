import {useState} from "react";
import {definitionInput,type DefinitionInput,type DefinitionCard} from "@co-growth/contracts/explain";
import type {Proposal} from "./draft";

export type Mode="term"|"question"|"followUp";
type Form={text:string;context:string;include:boolean;hint:string;addHint:boolean};
type Round={card:DefinitionCard;input:DefinitionInput;origin?:string};
export type Conversation={
  mode:Mode;forms:Record<Mode,Form>;rounds:Round[];at?:number;appending:boolean;
};
const form=(text="",context=""):Form=>({text,context,include:false,hint:"",addHint:false});
function excerpt(text:string){
  const cut=text.slice(0,4000);
  return /[\uD800-\uDBFF]$/.test(cut)?cut.slice(0,-1):cut;
}

// Keep the editable drafts in the workbench. Only the current, validated input
// may cross the model boundary. An earlier answer is always an explicit quote.
export function useConversation(selection:{term:string;context:string},saved?:Conversation){
  const [mode,setMode]=useState<Mode>(saved?.mode??"term");
  const [forms,setForms]=useState(()=>saved?.forms??({
    term:form(selection.term,selection.context),question:form(),followUp:form()
  }));
  const [rounds,setRounds]=useState<Round[]>(saved?.rounds??[]);
  const [at,select]=useState<number|undefined>(saved?.at);
  const [appending,append]=useState(saved?.appending??false);
  const current=at===undefined?undefined:rounds[at];
  const last=rounds.length-1;
  const following=mode==="followUp";
  const active=forms[mode];
  const {text,context,include,hint,addHint}=active;
  const term=following?rounds[0].input.term:text.trim();
  const input:DefinitionInput={
    term,...(mode!=="term"?{intent:mode}:{}),
    ...(following?{question:text.trim()}:{}),
    ...(include&&context.trim()?{context:context.trim()}:{}),
    ...(addHint&&hint.trim()?{hint:hint.trim()}:{})
  };
  const valid=definitionInput.safeParse(input).success;
  function update(part:Partial<Form>){
    setForms(prev=>({...prev,[mode]:{...prev[mode],...part}}));
  }
  function receive(card:DefinitionCard,origin?:string){
    const prior=appending?rounds:rounds.slice(0,-1);
    setRounds([...prior,{card,input,origin}]);
    select(prior.length);
    append(false);
  }
  function edit(card:DefinitionCard){
    setRounds(prev=>prev.map((value,index)=>index===at?{...value,card}:value));
  }
  function follow(){
    if(!current||at!==last)return;
    if(!appending)setForms(prev=>({...prev,followUp:form("",excerpt(current.card.content))}));
    setMode("followUp");
    append(true);
    select(undefined);
  }
  function revise(){
    if(!current||at!==last||appending)return;
    const kind=current.input.intent??"term";
    setMode(kind);
    append(false);
    select(undefined);
  }
  function proposal(all:boolean,source?:string):Proposal{
    const items=all?rounds.map(r=>r.card):current?[current.card]:[];
    return {items,links:items.slice(1).map((_,i)=>({from:i,to:i+1})),source,explanation:true};
  }
  const snapshot:Conversation={mode,forms,rounds,at,appending};
  const changed=rounds.length>0||Object.values(forms).some(f=>!!(f.text||f.hint||f.include||f.addHint));
  return {snapshot,changed,mode,setMode,active,update,valid,input,receive,current,edit,follow,revise,at,select,last,proposal,
    following,appending,canSaveAll:rounds.every(r=>!!r.card.content.trim())};
}
