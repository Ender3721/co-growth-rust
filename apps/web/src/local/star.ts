import type {Piece,Relation} from "./draft";
export function star(items:Piece[]):Relation[]{return items.slice(1).map((_,i)=>({from:0,to:i+1}));}
