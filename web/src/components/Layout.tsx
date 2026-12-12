import {useState} from "react";
import {NavLink,Outlet,useLocation} from "react-router-dom";
import {useOperations} from "../context/OperationsContext";
import ReplayControls from "./ReplayControls";
const routes=[
 ["/dashboard","Overview"],["/workloads","Workloads"],["/scheduling","Scheduling Studio"],["/decisions","Decision Inspector"],
 ["/analytics","Replay & Analytics"],["/grid","Grid Intelligence"],["/workers","Worker Fleet"]
];
export default function Layout(){
 const {pathname}=useLocation();const [open,setOpen]=useState(false);
 const {snapshot,error,notice,setNotice}=useOperations();
 const label=routes.find(r=>r[0]===pathname)?.[1]??"Overview";
 return <div className="cp-shell">
 <header className="cp-modebar"><NavLink className="cp-brand" to="/dashboard"><span className="cp-mark" aria-hidden="true">◈</span> Carbon Paradox</NavLink><span className="cp-product">Compute control</span><div className="cp-mode"><span className="cp-mode-dot"/> REPLAY <span>GB · UTC</span><time>{snapshot?.grid.observed_at?.replace("T"," ").replace("Z"," UTC")??"Awaiting capture"}</time></div><button className="mobile-menu-btn" aria-label="Open navigation menu" aria-expanded={open} onClick={()=>setOpen(!open)}>Menu</button></header>
 <nav className={"sidebar-nav cp-nav "+(open?"cp-nav-open":"")} aria-label="Primary navigation">{routes.map(([path,name],i)=><NavLink key={path} to={path} onClick={()=>setOpen(false)} className={({isActive})=>isActive?"cp-nav-active":""}>{i===0?<><span className="cp-nav-short">Operations</span><span className="cp-sr-only">Overview</span></>:name}</NavLink>)}</nav>
 <main className="cp-content"><div className="cp-page-heading"><div><div className="cp-eyebrow">{pathname==="/analytics"?"RESEARCH / POLICY EVALUATION":pathname==="/grid"||pathname==="/workers"?"INFRASTRUCTURE / SOURCES":"OPERATIONS / CONTROL"}</div><h1>{label}</h1></div><div className="cp-context">Historical planning workspace<br/><span className="mono">National Energy System Operator · GB</span></div></div>
 {error&&<div className="error" role="alert">{error}</div>}
 {notice&&<div className="success-banner" role="status"><span>{notice}</span><button onClick={()=>setNotice("")} className="btn-ghost-xs">Dismiss</button></div>}
 <ReplayControls/><Outlet/></main></div>
}
