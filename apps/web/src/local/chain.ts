import type {Piece,Relation} from "./draft";
export function chain(items:Piece[]):Relation[]{return items.slice(1).map((_,i)=>({from:i,to:i+1}));}
