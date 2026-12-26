import type { LinkedGraphInput } from "@co-growth/contracts/graph";
import type { LinkedGraph, LinkedGraphAnalysis, LinkedGraphKind, LinkedGraphNode } from "./model";

type Request = typeof import("../../api").api;
export type Submission = Omit<LinkedGraphInput, "nodes" | "team_id"> & {
  team_id: string; nodes: LinkedGraphNode[]; expected_version?: number;
};
type Stored = {graph:LinkedGraph};
type Collected = Stored & {card_ids:string[];created_count:number;already_collected:boolean};
type Imported = Stored & {project_id:string;card_ids:string[]};
type AnalysisInput = {kind:LinkedGraphKind;team_id:string;text?:string;url?:string;file_name?:string;model_selected?:string};

// Network paths, verbs and response shapes live at the data boundary. The
// controller decides when to save, collect or copy a particular revision.
export function graphTransport(request: Request) {
  const path = (id:string) => "/linked-graphs/"+encodeURIComponent(id);
  const send = <T>(url:string, body:unknown, signal?:AbortSignal, method="POST") =>
    request<T>(url,{ method, signal, body:JSON.stringify(body) });
  return {
    canvases(workspace:string,signal:AbortSignal) {
      return request<{canvases:Array<{id:string;title:string;team_id?:string;team_type?:string}>}>(
        "/canvases?team_id="+encodeURIComponent(workspace),{signal});
    },
    analyze(input:AnalysisInput,signal:AbortSignal) {
      return send<LinkedGraphAnalysis>("/linked-graphs/analyze",input,signal);
    },
    submit(body:Submission, id?:string, signal?:AbortSignal) {
      return id ? send<Stored>(path(id),body,signal,"PUT") : send<Stored>("/linked-graphs",body,signal);
    },
    remove(id:string, version:number, signal?:AbortSignal) {
      return send<unknown>(path(id),{expected_version:version},signal,"DELETE");
    },
    copy(id:string, toPersonal:boolean, team:string, requestId:string, signal?:AbortSignal) {
      return send<unknown>(path(id)+"/copy-to-"+(toPersonal?"personal":"team"),{team_id:team,request_id:requestId},signal);
    },
    collect(id:string, version:number, signal?:AbortSignal) {
      return send<Collected>(path(id)+"/collect",{expected_version:version},signal);
    },
    importCanvas(id:string, version:number, project:string, signal?:AbortSignal) {
      return send<Imported>(path(id)+"/canvas",{project_id:project,expected_version:version},signal);
    }
  };
}

export type GraphTransport = ReturnType<typeof graphTransport>;
