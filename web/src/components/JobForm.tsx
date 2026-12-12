import {useState,useRef,type RefObject} from "react";
import {type JobPriority,type Policy,type WorkflowManifestCreate,type WorkflowCreateResponse} from "../api/types";

interface Props{
 onSubmit:(manifest:WorkflowManifestCreate,key:string)=>Promise<WorkflowCreateResponse>;
 nameInputRef?:RefObject<HTMLInputElement>;
 existingNames?:string[];
 remaining:number;
 policy:Policy;
 captureStart?:number;
}
type Draft={id:string;name:string;kind:string;priority:JobPriority;release:string;deadline:string;minutes:string;cores:string;memory:string;energy:string;parents:string[];template:string;mode:string};
const presets=[
 {id:"backup",label:"Database backup",template:"backup",mode:"backup",minutes:"60",energy:"1"},
 {id:"analytics",label:"Batch analytics",template:"aggregate.v1",mode:"aggregate.v1",minutes:"90",energy:"1.5"},
 {id:"compression",label:"File compression",template:"gzip.v1",mode:"gzip.single",minutes:"60",energy:"1"},
 {id:"custom",label:"Custom workload",template:"custom",mode:"custom",minutes:"60",energy:"1"}
];
const local=(ms:number)=>{const d=new Date(ms);return new Date(ms-d.getTimezoneOffset()*60000).toISOString().slice(0,16)};
const fresh=(anchor:number):Draft=>({id:crypto.randomUUID().slice(0,12),name:"",kind:"compression",priority:"standard",release:local(anchor),deadline:local(anchor+21600000),minutes:"60",cores:"1",memory:"128",energy:"1",parents:[],template:"gzip.v1",mode:"gzip.single"});
const normalized=(s:string)=>s.trim().toLowerCase();
const utc=(ms:number)=>new Date(ms).toISOString().slice(0,16).replace("T"," ")+" UTC";
const finite=(s:string,lo:number,hi:number,integer=false)=>s.trim()!==""&&Number.isFinite(+s)&&+s>=lo&&+s<=hi&&(!integer||Number.isInteger(+s));
export default function JobForm({onSubmit,nameInputRef,existingNames=[],remaining,policy,captureStart}:Props){
 const [anchor]=useState(()=>Math.floor(Date.now()/60000)*60000);
 const [name,setName]=useState(""),[tasks,setTasks]=useState<Draft[]>(()=>[fresh(anchor)]),[errors,setErrors]=useState<Record<string,string>>({}),[busy,setBusy]=useState(false),[message,setMessage]=useState("");
 const key=useRef(crypto.randomUUID()),locked=useRef(false);
 const changed=()=>{key.current=crypto.randomUUID();setErrors({});setMessage("")};
 const patch=(id:string,p:Partial<Draft>)=>{changed();setTasks(a=>a.map(t=>t.id===id?{...t,...p}:t))};
 const remove=(id:string)=>{changed();setTasks(a=>a.filter(t=>t.id!==id).map(t=>({...t,parents:t.parents.filter(p=>p!==id)})))};
 const earliest=Math.min(...tasks.map(t=>Date.parse(t.release)));
 const preview=(value:string)=>captureStart!=null&&Number.isFinite(earliest)&&Number.isFinite(Date.parse(value))?utc(captureStart+Date.parse(value)-earliest):"—";
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();if(locked.current)return;const err:Record<string,string>={};
  if(!name.trim())err.name="Enter a workflow name.";else if(name.trim().length>80)err.name="Use 80 characters or fewer.";else if(existingNames.some(n=>normalized(n)===normalized(name)))err.name="A workflow with this name already exists.";
  if(!tasks.length||tasks.length>remaining)err.tasks="Choose a task count within the available workspace capacity.";
  const names=new Set<string>();
  for(const t of tasks){const k=t.id+".",n=normalized(t.name),r=Date.parse(t.release),d=Date.parse(t.deadline);
   if(!n||t.name.trim().length>80)err[k+"name"]="Enter a task name of 1–80 characters.";else if(names.has(n))err[k+"name"]="Choose a distinct task name within this workflow.";names.add(n);
   if(!Number.isFinite(r)||!Number.isFinite(d)||d<=r)err[k+"time"]="Choose a release and a later deadline.";
   else if(d-earliest>21600000)err[k+"time"]="Deadline must be within six hours of the earliest task release.";
   if(!finite(t.minutes,1,360,true))err[k+"minutes"]="Enter 1–360 whole minutes.";
   else if(Number.isFinite(r)&&Number.isFinite(d)&&+t.minutes*60000>d-r)err[k+"time"]="The duration exceeds this task’s available window.";
   if(!finite(t.cores,1,8,true))err[k+"cores"]="Enter 1–8 cores.";
   if(!finite(t.memory,1,16384,true))err[k+"memory"]="Enter 1–16384 MiB.";
   if(!finite(t.energy,0.00001,100))err[k+"energy"]="Enter positive energy, up to 100 kWh.";
   if(!t.template.trim()||!t.mode.trim()||t.template.length>128||t.mode.length>128)err[k+"advanced"]="Enter a valid template and execution mode.";
  }
  const seen=new Set<string>(),path=new Set<string>();const cycle=(id:string):boolean=>{if(path.has(id))return true;if(seen.has(id))return false;seen.add(id);path.add(id);const loop=(tasks.find(t=>t.id===id)?.parents??[]).some(cycle);path.delete(id);return loop};
  if(tasks.some(t=>cycle(t.id)))err.tasks="Dependencies contain a cycle. Remove a dependency to continue.";
  setErrors(err);if(Object.keys(err).length){setMessage("Review the highlighted fields.");return}
  locked.current=true;setBusy(true);setMessage("");
  try{
   const manifest:WorkflowManifestCreate={schema_version:1,name:name.trim(),zone:"GB",policy,tasks:tasks.map(t=>({key:"job-"+t.id,display_name:t.name.trim(),template:t.template.trim(),inputs:[],params:{energy_kwh:+t.energy},release:new Date(t.release).toISOString(),deadline:new Date(t.deadline).toISOString(),priority:t.priority,parents:t.parents.map(p=>"job-"+p),allowed_modes:[t.mode.trim()],max_runtime_s:+t.minutes*60,memory_mib:+t.memory,cores:+t.cores}))};
   await onSubmit(manifest,key.current);
  }catch(e){setMessage((e as Error).message)}finally{locked.current=false;setBusy(false)}
 };
 const fieldError=(id:string,field:string)=>errors[id+"."+field]&&<small id={id+"-"+field+"-error"} className="field-err">{errors[id+"."+field]}</small>;
 return <form className="wf-clean-form" onSubmit={submit} noValidate aria-busy={busy}>
 <div className="wf-intro"><label className="field"><span>Workflow name</span><input ref={nameInputRef} aria-label="Workflow name" aria-describedby={errors.name?"workflow-name-error":undefined} value={name} onChange={e=>{changed();setName(e.target.value)}} placeholder="e.g. Nightly data pipeline" maxLength={80} disabled={busy} aria-invalid={!!errors.name}/>{errors.name&&<small id="workflow-name-error" className="field-err">{errors.name}</small>}</label><div className="wf-context"><strong>GB · {policy==="guarded"?"Guarded":policy==="earliest"?"Immediate EDF":"Forecast minimum"}</strong><small>Policy applies to the entire queue. Change it in Replay workspace.</small><small>Available task slots: {remaining}</small></div></div>
 <div className="wf-note"><strong>Time and energy assumptions</strong><p>Use your local dates and times. The earliest release is aligned to the selected historical forecast; relative releases and deadlines remain unchanged. Each task uses a declared runtime and energy estimate, not physical measurements.</p></div>
 <div className="wf-list-heading"><h3>Workloads <span className="muted-sm">({tasks.length})</span></h3><button type="button" className="ghost" disabled={busy||tasks.length>=remaining} onClick={()=>{changed();setTasks(a=>[...a,fresh(anchor)])}}>+ Add workload</button></div>
 {message&&<div className="error" role="alert">{message}</div>}{errors.tasks&&<div className="error" role="alert">{errors.tasks}</div>}
 {tasks.map(t=><section key={t.id} className="wf-clean-task" aria-label={t.name.trim()||"New workload"}>
 <div className="wf-task-top"><strong>{t.name.trim()||"New workload"}</strong><button type="button" className="btn-ghost-xs" disabled={busy||tasks.length===1} onClick={()=>remove(t.id)}>Remove</button></div>
 <div className="wf-fields wf-identity"><label className="field"><span>Task name</span><input aria-label="Task name" aria-describedby={errors[t.id+".name"]?t.id+"-name-error":undefined} placeholder="e.g. Compress daily logs" value={t.name} maxLength={80} disabled={busy} onChange={e=>patch(t.id,{name:e.target.value})} aria-invalid={!!errors[t.id+".name"]}/>{fieldError(t.id,"name")}</label><label className="field"><span>Workload type</span><select value={t.kind} disabled={busy} onChange={e=>{const p=presets.find(p=>p.id===e.target.value)!;patch(t.id,{kind:p.id,template:p.template,mode:p.mode,minutes:p.minutes,energy:p.energy})}}>{presets.map(p=><option value={p.id} key={p.id}>{p.label}</option>)}</select></label><label className="field"><span>Priority</span><select value={t.priority} disabled={busy} onChange={e=>patch(t.id,{priority:e.target.value as JobPriority})}><option value="standard">Standard</option><option value="urgent">Urgent</option><option value="batch">Batch</option></select></label></div>
 <div className="wf-fields wf-times"><label className="field"><span>Release (local)</span><input type="datetime-local" value={t.release} disabled={busy} onChange={e=>patch(t.id,{release:e.target.value})}/><small>Replay: {preview(t.release)}</small></label><label className="field"><span>Deadline (local)</span><input type="datetime-local" value={t.deadline} disabled={busy} onChange={e=>patch(t.id,{deadline:e.target.value})}/><small>Replay: {preview(t.deadline)}</small></label></div>{fieldError(t.id,"time")}
 <div className="wf-fields wf-resources"><label className="field"><span>Duration (min)</span><input type="number" min={1} max={360} value={t.minutes} disabled={busy} onChange={e=>patch(t.id,{minutes:e.target.value})}/>{fieldError(t.id,"minutes")}</label><label className="field"><span>Energy (kWh)</span><input type="number" min={0.00001} step="any" value={t.energy} disabled={busy} onChange={e=>patch(t.id,{energy:e.target.value})}/>{fieldError(t.id,"energy")}</label><label className="field"><span>CPU cores</span><input type="number" min={1} max={8} value={t.cores} disabled={busy} onChange={e=>patch(t.id,{cores:e.target.value})}/>{fieldError(t.id,"cores")}</label><label className="field"><span>Memory (MiB)</span><input type="number" min={1} max={16384} value={t.memory} disabled={busy} onChange={e=>patch(t.id,{memory:e.target.value})}/>{fieldError(t.id,"memory")}</label></div>
 {tasks.length>1&&<div className="wf-dependencies"><strong>Run after</strong><div className="wf-parent-chips">{tasks.filter(p=>p.id!==t.id).map(p=><label key={p.id} className="parent-chip"><input type="checkbox" checked={t.parents.includes(p.id)} disabled={busy} onChange={e=>patch(t.id,{parents:e.target.checked?[...t.parents,p.id]:t.parents.filter(id=>id!==p.id)})}/>{p.name||"Unnamed workload"}</label>)}</div></div>}
 <details open={t.kind==="custom"?true:undefined}><summary>Advanced execution settings</summary><div className="wf-fields wf-times"><label className="field"><span>Template identifier</span><input value={t.template} disabled={busy} onChange={e=>patch(t.id,{template:e.target.value})}/></label><label className="field"><span>Execution mode</span><input value={t.mode} disabled={busy} onChange={e=>patch(t.id,{mode:e.target.value})}/></label></div><small>Identifiers describe the modeled execution profile; they do not invoke a physical worker.</small>{fieldError(t.id,"advanced")}</details>
 </section>)}
 <div className="wf-submit"><small>{tasks.length} workload{tasks.length===1?"":"s"} · {tasks.reduce((n,t)=>n+(Number(t.energy)||0),0).toFixed(2)} kWh estimated energy</small><button type="submit" className="primary" disabled={busy||remaining<=0}>{busy?"Calculating schedule…":"Create workflow & calculate schedule"}</button></div></form>
}
