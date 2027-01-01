import {lazy,Suspense} from "react";
import {Status} from "./controls";
import type {Location} from "./service";
import "./tools.css";

const Universe=lazy(()=>import("./Universe"));
const Reverse=lazy(()=>import("./Reverse"));
const Ratings=lazy(()=>import("./Ratings"));
export default function Tools({route}:{route:Location}){
  return <Suspense fallback={<Status busy reload={()=>{}}/>}>
    {route.page==="universe"?<Universe/>:route.page==="reverse"?<Reverse/>:<Ratings/>}
  </Suspense>;
}
