import {useEffect,useRef,useState} from "react";
import {Link} from "react-router-dom";
import JobDetails from "../components/JobDetails";
import JobForm from "../components/JobForm";
import JobTable from "../components/JobTable";
import {useOperations} from "../context/OperationsContext";
import {workspace} from "../api/replay";
export default function WorkloadsPage(){
 const {snapshot,jobs,workers,decision,selected,selectedJob,loading,error,cancellingId,handleSelectJob,handleCancel,handleCreateWorkflow}=useOperations();
 const [open,setOpen]=useState(false),[saving,setSaving]=useState(false);
 const dialog=useRef<HTMLDialogElement>(null),nameInput=useRef<HTMLInputElement>(null),trigger=useRef<HTMLButtonElement>(null);
 const remaining=Math.max(0,16-jobs.length);
 const close=()=>{if(saving)return;dialog.current?.close();setOpen(false);trigger.current?.focus()};
 useEffect(()=>{if(open&&dialog.current&&!dialog.current.open){dialog.current.showModal();nameInput.current?.focus()}},[open]);
 const counts={reserved:jobs.filter(j=>j.state==="reserved").length,unresolved:jobs.filter(j=>j.state==="unresolved").length,cancelled:jobs.filter(j=>j.state==="cancelled").length};
 return <div className="route-stack workloads-page">
 <section className="panel wf-queue-toolbar"><div className="panel-head"><div><h2>Workload queue</h2><p className="panel-sub">{jobs.length} tasks across {new Set(jobs.map(j=>j.workflow_id)).size} workflows · {remaining} available slots</p></div><div className="actions"><Link to="/dashboard" className="btn-outline-link">View schedule ↗</Link><button ref={trigger} disabled={loading||!snapshot||remaining===0} onClick={()=>setOpen(true)}>+ Create New Workflow</button></div></div><div className="wf-queue-counts"><span><strong>{counts.reserved}</strong> Reserved</span><span><strong>{counts.unresolved}</strong> Unresolved</span><span><strong>{counts.cancelled}</strong> Cancelled</span></div></section>
 <div className="job-mgmt-grid wf-directory"><section className="panel" aria-label="Workflows and tasks directory"><div className="panel-head"><div><h2>Workflows &amp; tasks</h2><p className="panel-sub">Select a workload to inspect its schedule and constraints.</p></div></div><JobTable jobs={jobs} workers={workers} decision={decision} selected={selected} onSelect={handleSelectJob} onCancel={handleCancel} showControls loading={loading} error={error} cancellingId={cancellingId}/></section>
 <aside className="job-side-stack"><section className="panel job-details-sticky"><div className="panel-head"><h2>Task details</h2>{selectedJob&&<Link to={"/dashboard?job="+encodeURIComponent(selectedJob.job_id)}>View in schedule ↗</Link>}</div><JobDetails job={selectedJob} decision={decision} workers={workers} onCancel={handleCancel} cancellingId={cancellingId}/></section></aside></div>
 {open&&<dialog ref={dialog} className="wf-dialog" aria-labelledby="wf-dialog-title" onCancel={e=>{e.preventDefault();close()}}><div className="wf-dialog-head"><div><h2 id="wf-dialog-title">Create workflow</h2><p>Define the workloads and their scheduling constraints.</p></div><button type="button" className="ghost" disabled={saving} onClick={close} aria-label="Close workflow form">✕</button></div><JobForm nameInputRef={nameInput} existingNames={jobs.map(j=>j.workflow_name??j.workflow_id)} remaining={remaining} policy={workspace().policy} captureStart={snapshot?.grid.slots[0]?.start_ms} onSubmit={async(m,k)=>{setSaving(true);try{const receipt=await handleCreateWorkflow(m,k);dialog.current?.close();setOpen(false);trigger.current?.focus();return receipt}finally{setSaving(false)}}}/></dialog>}</div>
}
