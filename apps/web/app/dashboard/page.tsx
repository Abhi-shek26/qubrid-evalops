"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { apiFetch } from "../../lib-api";
import { useRequireAuth } from "../../lib/useRequireAuth";

type Run={id:string;name:string;status:string;qualityScore:number|null;createdAt:string};
type Project={id:string;name:string;model:string;description?:string;experiments:Run[];
  _count:{experiments:number;datasets:number;evaluators:number}};

export default function Dashboard(){
  const {user}=useRequireAuth();
  const [projects,setProjects]=useState<Project[]>();
  const [query,setQuery]=useState("");
  const [error,setError]=useState("");
  const [failedOnly,filter]=useState(false);
  useEffect(()=>{
    if(!user)return;
    let alive=true;
    async function load(){
      try{
        const data=await apiFetch<Project[]>("/api/v1/projects",{auth:true});
        if(alive){setProjects(data);setError("");}
      }catch(e){if(alive)setError((e as Error).message);}
    }
    load();
    const timer=setInterval(load,30000);
    return ()=>{alive=false;clearInterval(timer);};
  },[user]);
  const all=projects||[];
  const failed=all.filter(p=>p.experiments[0]?.status==="FAILED");
  const visible=(failedOnly?failed:all).filter(p=>(p.name+" "+p.model).toLowerCase().includes(query.toLowerCase().trim()));
  const stats=[
    ["Projects",all.length],["Datasets",all.reduce((n,p)=>n+p._count.datasets,0)],
    ["Experiments",all.reduce((n,p)=>n+p._count.experiments,0)],["Latest run failed",failed.length]
  ];
  return <main>
    <div className="split heading">
      <div><div className="eyebrow">Workspace</div><h1>Evaluation dashboard</h1></div>
      <Link className="btn" href="/projects/new">＋ New project</Link>
    </div>
    {error&&<p role="alert">{error} <button onClick={()=>location.reload()}>Retry</button></p>}
    {!projects&&!error&&<p role="status">Loading projects…</p>}
    {projects&&<>
      <section className="metrics" aria-label="Workspace totals">
        {stats.map(([label,n],i)=><div key={label}><small>{label}</small><strong className={i===3&&n?"bad":""}>{n}</strong></div>)}
      </section>
      <div className="split tools">
        <div className="switcher">{["All projects","Latest failures"].map((tab,i)=>
          <button key={tab} aria-pressed={failedOnly===!!i} onClick={()=>filter(!!i)}>{tab}</button>)}</div>
        <input type="search" aria-label="Search by project or model" placeholder="Search projects or models" value={query} onChange={e=>setQuery(e.target.value)}/>
      </div>
      {!visible.length&&<div className="card">{!all.length?"Create your first project to start evaluating.":"No projects match this filter."}</div>}
      <div className="projects">{visible.map(p=>{
        const path="/projects/"+p.id;
        const last=p.experiments[0];
        return <article className="card project-box" key={p.id}>
          <div className="split"><span className="model-id">{p.model}</span>
            <span className={"state "+last?.status}>{last?.status||"No runs"}</span></div>
          <h2><Link href={path}>{p.name} ↗</Link></h2>
          {p.description&&<p>{p.description}</p>}
          <small>{p._count.datasets} dataset{p._count.datasets===1?"":"s"} · {p._count.evaluators} evaluator{p._count.evaluators===1?"":"s"} · {p._count.experiments} experiment{p._count.experiments===1?"":"s"}</small>
          {last?<Link className="split last" href={path+"/experiments/"+last.id}>
            <div><small>Latest run · {new Date(last.createdAt).toLocaleDateString()}</small><h3>{last.name}</h3></div>
            <strong>{last.qualityScore==null?"—":Number(last.qualityScore.toFixed(1))+"%"}</strong>
          </Link>:<Link className="last" href={path+"/datasets"}>Set up a dataset →</Link>}
          <div className="shortcuts"><Link href={path}>Overview</Link><Link href={path+"/compare"}>Compare</Link><Link href={path+"/integration"}>Settings & CI</Link></div>
        </article>;
      })}</div>
    </>}
  </main>;
}
