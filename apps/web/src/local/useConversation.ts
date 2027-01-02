import {useState} from "react";
import {definitionInput,type DefinitionInput,type DefinitionCard} from "@co-growth/contracts/explain";
import type {Proposal} from "./draft";
import {readCanvasMultiTurnEnabled} from "../canvasFollowUpPreference";
import {branchQuote,excerpt,htmlHint,prepareAnswer} from "./canvasQuestionOptions";

export type Mode="term"|"question"|"followUp";
type Form={text:string;context:string;include:boolean;hint:string;addHint:boolean;branch?:boolean};
type Round={card:DefinitionCard;input:DefinitionInput;origin?:string};
export type Conversation={
  mode:Mode;forms:Record<Mode,Form>;rounds:Round[];at?:number;appending:boolean;
};
const form=(text="",context=""):Form=>({text,context,include:false,hint:"",addHint:false});
// Only explicit opt-in quotes from this branch enter the editable form.
// Turning off multi-turn also clears automatically selected draft history.
export function useConversation(selection:{term:string;context:string;prior?:string[]},saved?:Conversation){
  const [mode,setMode]=useState<Mode>(saved?.mode??"term");
  const [forms,setForms]=useState<Record<Mode,Form>>(()=>{
    const multi=readCanvasMultiTurnEnabled();
    if(saved){
      if(multi)return saved.forms;
      const next={...saved.forms};
      for(const key of ["term","question","followUp"] as const)if(next[key].branch){
        const previous=saved.rounds[saved.rounds.length-(saved.appending?1:2)];
        next[key]={...next[key],branch:false,include:false,context:key==="followUp"?excerpt(previous?.card.content||""):selection.context};
      }
      return next;
    }
    const prior=multi?selection.prior:undefined;
    const term=form(selection.term,selection.context);
    if(prior?.length){
      term.context=branchQuote([...prior,selection.context]);term.branch=true;term.include=true;
    }
    return {term,question:form(),followUp:form()};
  });
  const [rounds,setRounds]=useState<Round[]>(saved?.rounds??[]);
  const [at,select]=useState<number|undefined>(saved?.at);
  const [appending,append]=useState(saved?.appending??false);
  const current=at===undefined?undefined:rounds[at];
  const last=rounds.length-1;
  const following=mode==="followUp";
  const active=forms[mode];
  const {text,context,include,hint,addHint}=active;
  const term=following?rounds[0].input.term:text.trim();
  const html=htmlHint(following?text.trim():term,addHint?hint.trim():"");
  const input:DefinitionInput={
    term,...(mode!=="term"?{intent:mode}:{}),
    ...(following?{question:text.trim()}:{}),
    ...(include&&context.trim()?{context:context.trim()}:{}),
    ...(html.hint?{hint:html.hint}:{})
  };
  const valid=definitionInput.safeParse(input).success;
  function update(part:Partial<Form>){
    setForms(prev=>({...prev,[mode]:{...prev[mode],...part}}));
  }
  function receive(card:DefinitionCard,origin?:string){
    const prior=appending?rounds:rounds.slice(0,-1);
    setRounds([...prior,{card:{...card,content:prepareAnswer(card.content,html.requested)},input,origin}]);
    select(prior.length);
    append(false);
  }
  function edit(card:DefinitionCard){
    setRounds(prev=>prev.map((value,index)=>index===at?{...value,card}:value));
  }
  function follow(){
    if(!current||at!==last)return;
    if(!appending){
      const next=form("",excerpt(current.card.content));
      if(readCanvasMultiTurnEnabled()){
        const turns=rounds.slice(-4).map(r=>[r.input.question||r.input.term,r.card.content].join("\n"));
        next.context=branchQuote(turns);
        next.include=true;next.branch=true;
      }
      setForms(prev=>({...prev,followUp:next}));
    }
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
  return {snapshot,changed,html,mode,setMode,active,update,valid,input,receive,current,edit,follow,revise,at,select,last,proposal,
    following,appending,canSaveAll:rounds.every(r=>!!r.card.content.trim())};
}
