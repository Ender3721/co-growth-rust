import type {CanvasNode,CanvasDraft} from "../../types";
import type {GenerationTransport} from "../canvas-generation";

/** The workspace owns selection and editing. Extensions can request an
 * operation, but never receive mutable node objects or a store setter. */
export type CanvasAccess = {
  canvasId:string;
  selection():readonly string[];
  viewport():{x:number;y:number;zoom:number}|undefined;
  locate(ids:readonly string[]):void;
  /** Fit visible cards without changing the selection, folding or document. */
  frame?(ids:readonly string[],options?:{avoidTools?:boolean;rightBoundary?:number}):void;
  select(ids:readonly string[]):void;
  create():void;
  openEngineering?():void;
  openExport?():void;
  document?():{draft:CanvasDraft;dirty:boolean;saving:boolean};
  saveDocument?():Promise<boolean>;
  insertDocument?(draft:CanvasDraft):void;
  cards():ReadonlyArray<Readonly<Pick<CanvasNode,"id"|"title">>>;
};
export type CanvasHost = {
  directory?:(request:import("@co-growth/contracts/graph").DirectoryRequest,signal:AbortSignal)=>Promise<unknown>;
  /** When this view has no saved preference, start with a compact reading layout. */
  initialReading?:boolean;
  enabled:(operation:string)=>boolean;
  modes?:(access:CanvasAccess,beforeOpen:()=>void)=>import("react").ReactNode;
  register?:(access:CanvasAccess|null)=>void;
  favorites?:ReadonlySet<string>;
  spaceObjects?:boolean;
  placementAccess?:import("../space-objects").PlacementAccess;
  file?:{
    relationKind?:(id:string)=>string|undefined;exportOpen?:(open:boolean)=>void;
    viewport?:ReturnType<CanvasAccess["viewport"]>;status:(dirty:boolean,saving:boolean)=>void;
    onDraft?:(draft:CanvasDraft)=>void;
    /** A compact host can place these same actions outside the canvas surface. */
    touchBar?:(actions:{
      mode:"select"|"pan"|"draw";
      choose:(mode:"select"|"pan")=>void;
      searching:boolean;
      search:(open:boolean)=>void;
      create:()=>void;
    })=>import("react").ReactNode;
    /** Replace destructive edge gestures with read-only relation inspection. */
    inspectRelation?:(id:string)=>void;
  };
  compact?:boolean;
  explanation?:"available"|"offline"|"hidden";
  explain?:(nodeId:string,term:string)=>void;
  collect?:(kind:"card"|"graph",nodeId:string)=>void;
  transport?:GenerationTransport;
};
