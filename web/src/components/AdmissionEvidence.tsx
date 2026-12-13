import type {AdmissionBlocker,OperationsSnapshot,WorkflowJob} from "../api/types";
function describe(b:AdmissionBlocker){
 switch(b.code){
 case "CPU_EXCEEDS_WORKER": return `Requires ${b.required} CPU cores; compatible worker has ${b.available}.`;
 case "RAM_EXCEEDS_WORKER": return `Requires ${b.required} MiB; compatible worker has ${b.available} MiB.`;
 case "WINDOW_TOO_SHORT": return `Requires ${(b.required??0)/60000} minutes; release-to-deadline window has ${(b.available??0)/60000}.`;
 case "NO_CONTIGUOUS_WINDOW": return `In the attempted layout, longest usable gap is ${(b.available??0)/60000} min; task requires ${(b.required??0)/60000} min. Other orderings may fit.`;
 case "NO_COMPATIBLE_PROFILE": return "No compatible worker and profile satisfy all requirements together.";
 case "SEARCH_INCONCLUSIVE": return "The admission heuristic did not find a placement. This is not proof that no schedule exists.";
 default:return "Reason unavailable · "+b.code;
 }
}
export default function AdmissionEvidence({snapshot,job}:{snapshot:OperationsSnapshot|null;job:WorkflowJob}){
 if(job.state!=="unresolved")return null;
 const a=snapshot?.admissions?.find(a=>a.workflow_id===job.workflow_id);
 const reasons=a?.blockers??[];
 const seen=new Set<string>(),unique=reasons.filter(b=>{const k=[b.code,b.job_id,b.required,b.available].join("|");if(seen.has(k))return false;seen.add(k);return true});
 return <div className="admission-evidence" role="status"><strong>Not admitted</strong><p>{a&&a.task_ids.length>1?"This workflow is admitted as a group; its tasks cannot be partially reserved.":"This task is outside the admitted cohort."}</p>{unique.length?unique.map((b,i)=><p key={i}>{b.job_id!==job.job_id&&<strong>{snapshot?.jobs.find(j=>j.job_id===b.job_id)?.display_name??b.job_id}: </strong>}{describe(b)}</p>):<p>Reason unavailable · {a?.engine_code??"no admission evidence"}</p>}<small>Changing carbon policy alone cannot admit an excluded workload. Review the inputs or capacity.</small></div>
}
