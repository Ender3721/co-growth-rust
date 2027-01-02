import {post} from "../../api";
import type {Operation} from "../manage/service";

type TraceOperation = Operation & {action:
  "traceSources" | "previewTrace" | "shareTrace" | "withdrawTrace" |
  "bundles" | "bundle" | "bundleUnlock" | "bundlePreview" | "bundleCreate" | "bundleEdit" |
  "bundleManage" | "bundleItem" | "bundleImport"};
type Response<T> = {ok:true;data:T} | {ok:false;code:string};

// Keep codes intact: conflicts require a new preview, never automatic republication.
// The native client owns the device session, route and workspace checks.
export async function traceRequest<T>(operation: TraceOperation, signal?: AbortSignal) {
  signal?.throwIfAborted();
  const response=await post<Response<T>>("/online/manage",operation,{signal});
  signal?.throwIfAborted();
  if(!response.ok)throw Error(response.code);
  return response.data;
}
