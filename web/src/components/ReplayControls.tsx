import {useState,useEffect,useRef} from "react";
import {configure,resetWorkspace,workspace} from "../api/replay";
import {useOperations} from "../context/OperationsContext";
import type {Policy} from "../api/types";
export default function ReplayControls(){
 const {snapshot,refresh,setError,setNotice,setSelectedSlotMs}=useOperations();
 const [draft,setDraft]=useState(()=>workspace()),[busy,setBusy]=useState(false),[playing,setPlaying]=useState(false),[advanced,setAdvanced]=useState(false);
 const locked=useRef(false);
 useEffect(()=>{setDraft(workspace())},[snapshot?.op_version]);
 const n=snapshot?.case_count??127;
 const apply=async(reset=false,caseOverride?:number,quiet=false,policy?:Policy)=>{
  if(locked.current)return;locked.current=true;setBusy(true);
  try{if(reset){await resetWorkspace();setDraft(workspace())}else await configure({case:caseOverride??draft.case,cores:draft.cores,memory:draft.memory,overhead:draft.overhead,margin:draft.margin,policy:policy??draft.policy});
   setSelectedSlotMs(null);await refresh();if(!quiet)setNotice("Schedule recalculated against selected archived forecast.")
  }catch(e){setPlaying(false);setError((e as Error).message)}finally{locked.current=false;setBusy(false)}
 };
 useEffect(()=>{if(!playing||busy)return;if(workspace().case>=n-1){setPlaying(false);return}const t=setTimeout(()=>void apply(false,workspace().case+1,true),1800);return()=>clearTimeout(t)},[playing,busy,snapshot?.op_version,n]);
 const stop=()=>setPlaying(false);
 return <section className="cp-replay" aria-label="Replay workspace controls"><div className="cp-replay-main"><div className="cp-replay-label"><h2>Replay workspace</h2><small>November 2026 · 127 captured forecasts</small></div><div className="cp-capture-nav"><button className="ghost" disabled={busy||playing||draft.case<=0} aria-label="Previous capture" onClick={()=>apply(false,draft.case-1)}>‹</button><label>Forecast case<input aria-label="Forecast case" type="number" min={0} max={n-1} value={draft.case} disabled={playing} onChange={e=>setDraft({...draft,case:+e.target.value})}/></label><span className="mono cp-count">/ {n-1}</span><button className="ghost" disabled={busy||playing||draft.case>=n-1} aria-label="Next capture" onClick={()=>apply(false,draft.case+1)}>›</button><button className="ghost" aria-label={playing?"Pause replay":"Play replay"} disabled={!playing&&draft.case>=n-1} onClick={()=>setPlaying(v=>!v)}>{playing?"Ⅱ Pause":"▶ Play"}</button></div><label className="cp-policy">Policy<select value={draft.policy} disabled={busy||playing} onChange={e=>{const policy=e.target.value as Policy;setDraft({...draft,policy});void apply(false,undefined,false,policy)}}><option value="guarded">Guarded</option><option value="earliest">Immediate EDF</option><option value="forecast_minimum">Forecast minimum</option></select></label><button disabled={busy||playing} onClick={()=>apply()}>{busy?"Calculating…":"Recalculate"}</button><button className="ghost" onClick={()=>{stop();setAdvanced(v=>!v)}} aria-expanded={advanced}>Settings {advanced?"−":"+"}</button></div>
 <div className="cp-replay-note"><span>6-hour horizon · modeled energy and compute capacity · browser-local queue</span><span className="mono">{snapshot?.grid.observed_at?.replace("T"," ").replace("Z"," UTC")??"Loading capture"}</span></div>
 {advanced&&<div className="replay-fields cp-settings"><label>CPU cores<input type="number" min={1} max={8} value={draft.cores} onChange={e=>setDraft({...draft,cores:+e.target.value})}/></label><label>RAM (MiB)<input type="number" min={128} max={16384} value={draft.memory} onChange={e=>setDraft({...draft,memory:+e.target.value})}/></label><label>Shift cost (g)<input type="number" min={0} max={40} value={draft.overhead} onChange={e=>setDraft({...draft,overhead:+e.target.value})}/></label><label>Risk margin (g)<input type="number" min={0} max={50} value={draft.margin} onChange={e=>setDraft({...draft,margin:+e.target.value})}/></label><button className="ghost" disabled={busy} onClick={()=>{if(window.confirm("Reset this browser's replay queue and settings?"))apply(true)}}>Reset workspace</button></div>}</section>
}
