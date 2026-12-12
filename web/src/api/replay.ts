import { ApiRequestError, type Api, type OperationsSnapshot, type WorkflowManifestCreate, type Policy, type JobPriority } from "./types";

type Task = {workflow_name?:string;display_name?:string;created_at?:string;submitted_release?:string;submitted_deadline?:string;id:string;workflow:string;key:string;template:string;mode:string;release:number;deadline:number;duration:number;cores:number;memory:number;energy:number;parents:string[];priority:JobPriority;version:number;cancelled?:boolean;cancel_reason?:string};
export type Workspace = {case:number;version:number;cores:number;memory:number;overhead:number;margin:number;policy:Policy;tasks:Task[]};
const defaultState=():Workspace=>({case:5,version:1,cores:1,memory:1024,overhead:10,margin:0,policy:"guarded",tasks:[
{id:"backup",workflow:"baseline",key:"Database backup",template:"backup",mode:"backup",release:0,deadline:14400,duration:3600,cores:1,memory:128,energy:1,parents:[],priority:"standard",version:1},
{id:"analytics",workflow:"baseline",key:"Batch analytics",template:"aggregate",mode:"aggregate",release:0,deadline:21600,duration:5400,cores:1,memory:128,energy:1.5,parents:[],priority:"standard",version:1}]});
const KEY="carbon-paradox-replay-v1";
function load():Workspace {try{const raw=localStorage.getItem(KEY);if(raw){const x=JSON.parse(raw);if(Array.isArray(x.tasks)&&Number.isInteger(x.version))return x;}}catch{}return defaultState()}
let state=load();
let cache:OperationsSnapshot|null=null;
let inflight:Promise<OperationsSnapshot>|null=null;
let mutation:Promise<unknown>=Promise.resolve();
const listeners=new Set<()=>void>();
const receipts=new Map<string,Awaited<ReturnType<Api["submitWorkflow"]>>>();
export const workspace=()=>state;
export const subscribeReplay=(cb:()=>void)=>{listeners.add(cb);return()=>{listeners.delete(cb)}};
async function request(s:Workspace):Promise<OperationsSnapshot>{
 const res=await fetch("/api/control",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(s)});
 const body=await res.json().catch(()=>null);
 if(!res.ok||!body?.grid)throw new ApiRequestError(res.status,body,"Replay service unavailable");
 return body;
}
async function get():Promise<OperationsSnapshot>{
 await mutation.catch(()=>{});
 if(cache)return cache;
 if(!inflight){const pinned=state;inflight=request(pinned).then(v=>{if(state===pinned)cache=v;return v}).finally(()=>{inflight=null})}
 return inflight;
}
function apply<T>(fn:(current:Workspace)=>{next:Workspace;result:(snap:OperationsSnapshot)=>T}):Promise<T>{
 const action=mutation.catch(()=>{}).then(async()=>{
  const {next,result}=fn(state);next.version=state.version+1;
  const snap=await request(next);
  state=next;cache=snap;try{localStorage.setItem(KEY,JSON.stringify(state))}catch{}
  listeners.forEach(cb=>cb());return result(snap)
 });
 mutation=action;return action;
}
export function configure(patch:Partial<Omit<Workspace,"tasks"|"version">>){return apply(s=>({next:{...s,...patch},result:snap=>snap}))}
export function resetWorkspace(){return apply(()=>({next:defaultState(),result:snap=>snap}))}
function fail(message:string):never{throw new ApiRequestError(400,{code:"INVALID_REPLAY_INPUT",message},message)}
export const replayApi:Api={
 getOperations:async()=>get(),
 getGrid:async()=> (await get()).grid,
 getWorkers:async()=> (await get()).workers,
 getDecision:async id=>{const d=(await get()).decision;if(!d||d.decision_id!==id)throw new ApiRequestError(404,{message:"Decision not in current replay"},"Not found");return d},
 getWorkflow:async id=>{const s=await get(),tasks=s.jobs.filter(j=>j.workflow_id===id);if(!tasks.length)throw new ApiRequestError(404,{message:"Workflow not found"},"Not found");return {workflow_id:id,zone:"GB",policy:state.policy,admission_status:tasks.some(t=>t.state==="unresolved")?"unresolved":"admitted",tasks}},
 submitWorkflow:async(m:WorkflowManifestCreate,key?:string)=>{
  if(key&&receipts.has(key))return receipts.get(key)!;
  if(m.zone!=="GB")fail("Only the archived GB grid is available in this workspace.");
  if(!m.tasks.length||m.tasks.length>16)fail("Choose one to sixteen tasks.");
  if(new Set(m.tasks.map(t=>t.key)).size!==m.tasks.length)fail("Task keys must be unique within a workflow.");
  const name=m.name?.trim();if(name&&name.length>80)fail("Workflow name must be at most 80 characters.");
  const created=new Date().toISOString();
  const wf=crypto.randomUUID().slice(0,12), ids=Object.fromEntries(m.tasks.map(t=>[t.key,wf+"-"+t.key]));
  const anchor=Math.min(...m.tasks.map(t=>Date.parse(t.release)));
  const tasks:Task[]=m.tasks.map(t=>{
   const dur=t.max_runtime_s,release=Math.round((Date.parse(t.release)-anchor)/1000),deadline=Math.round((Date.parse(t.deadline)-anchor)/1000);
   if(!Number.isFinite(release)||!Number.isFinite(deadline)||release<0||deadline>21600||deadline<=release)fail("Use a deadline within six hours of the first task release.");
   const energy=t.params.energy_kwh;
   if(energy!==undefined&&(typeof energy!=="number"||!Number.isFinite(energy)||energy<=0))fail("energy_kwh must be positive.");
   if(t.parents.some(p=>!ids[p]))fail("Unknown parent.");
   return {workflow_name:name,display_name:t.display_name?.trim()||t.key,created_at:created,submitted_release:t.release,submitted_deadline:t.deadline,id:ids[t.key],workflow:wf,key:t.key,template:t.template,mode:t.allowed_modes[0]??"modeled",release,deadline,duration:dur,cores:t.cores??1,memory:t.memory_mib,energy:typeof energy==="number"?energy:dur/3600,parents:t.parents.map(p=>ids[p]),priority:t.priority,version:1};
  });
  const receipt=await apply(s=>{if(s.tasks.length+tasks.length>16)fail("Workspace is limited to sixteen tasks. Reset to clear the queue.");
   if(name&&s.tasks.some(t=>t.workflow_name?.toLowerCase()===name.toLowerCase()))fail("Choose a different workflow name so that tasks are easy to distinguish.");
   return {next:{...s,tasks:[...s.tasks,...tasks]},result:(snap:OperationsSnapshot)=>({workflow_id:wf,task_ids:ids,status_url:"/workloads",state:snap.jobs.filter(j=>j.workflow_id===wf).every(j=>j.state==="reserved")?"admitted" as const:"unresolved" as const})}});
  if(key)receipts.set(key,receipt);return receipt;
 },
 cancelJob:async(id,body)=>apply(s=>{
  const job=s.tasks.find(t=>t.id===id);if(!job)throw new ApiRequestError(404,{message:"Task not found"},"Not found");
  if(job.version!==body.expected_version)throw new ApiRequestError(409,{code:"VERSION_CONFLICT",message:"Task version changed",current_version:job.version},"Conflict");
  if(job.cancelled)fail("Task already cancelled");
  if(s.tasks.some(t=>!t.cancelled&&t.parents.includes(id)))fail("Cancel dependent tasks before cancelling this parent.");
  const version=job.version+1;
  return {next:{...s,tasks:s.tasks.map(t=>t.id===id?{...t,cancelled:true,cancel_reason:body.reason,version}:t)},result:()=>({job_id:id,state:"cancelled" as const,cancel_pending:false,version,reason:body.reason})};
 })
};
