import {useState,useEffect,useCallback,useRef} from "react";
import ForecastChart from "./ForecastChart";
import type {GridSeries} from "../api/types";
export default function LiveGrid(){
 const [grid,setGrid]=useState<GridSeries|null>(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const inFlight=useRef(false);
 const refresh=useCallback(async()=>{if(inFlight.current)return;inFlight.current=true;setBusy(true);
 try{const res=await fetch("/api/control?live=1",{cache:"no-store"});const x=await res.json();if(!res.ok||!Array.isArray(x.slots))throw Error(x.message??"Grid provider unavailable");setGrid(x);setError("")}
 catch(e){setError((e as Error).message)}finally{inFlight.current=false;setBusy(false)}},[]);
 useEffect(()=>{void refresh();const t=setInterval(refresh,60000);return()=>clearInterval(t)},[refresh]);
 return <section className="panel" aria-label="Live NESO grid forecast"><div className="panel-head"><div><h2>Live grid outlook</h2><p className="panel-sub">GB national forecast · next six hours · refreshes every minute while this page is open. Independent of the archived replay.</p></div><button disabled={busy} onClick={refresh}>{busy?"Fetching…":"Refresh live grid"}</button></div>
 {grid&&<p className="muted-sm">Retrieved {grid.observed_at?new Date(grid.observed_at).toLocaleString():"—"} · NESO Carbon Intensity API {error?" · previous capture retained":""}</p>}
 {error&&<p role="status" className="error">{error}. Historical replay remains available.</p>}
 {grid?<ForecastChart grid={grid} decision={null} jobs={[]} />:busy?<p>Fetching the latest grid forecast…</p>:null}</section>
}
