"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "../lib-api";
import { makeWorkflow } from "../lib/workflow";

type RemoteRun = {id:string; attempt:number; status:string; sha:string; pr?:number; created:string};
type Feed = {repo:string|null;dispatch?:boolean;runs:RemoteRun[]};
type Evaluation = {id:string;ciMetadata:string|null;status:string;qualityScore?:number|null};

export default function GithubRuns({id,evaluations}:{id:string;evaluations:Evaluation[]}) {
  const [feed,setFeed]=useState<Feed>();
  const [preview,setPreview]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [busy,setBusy]=useState(false);
  const [sha,setSha]=useState("");
  const [revision,refresh]=useState(0);
  const path="/api/v1/github/"+id+"/runs";
  useEffect(()=>{
    let active=true;
    async function load(){
      try {
        const next=await apiFetch<Feed>(path,{auth:true});
        if(active){setFeed(next);setError("");}
      } catch(e){if(active)setError(e instanceof Error?e.message:"Sync failed");}
    }
    load();
    const timer=setInterval(load,20000);
    return ()=>{active=false;clearInterval(timer);};
  },[path,revision]);

  async function dispatch(){
    if(!confirm("Start evalops.yml on main in "+feed?.repo+"? This can consume Actions minutes and model credits."))return;
    setBusy(true);
    setMessage("");
    try {
      await apiFetch(path,{method:"POST",auth:true});
      setMessage("GitHub accepted the request. The workflow will appear after synchronization.");
      refresh(v=>v+1);
    } catch(e){setMessage(e instanceof Error?e.message:"Dispatch failed");}
    finally{setBusy(false);}
  }

  const sample = preview && feed?.repo===null;
  const visible = sample ? {
    repo:"sample/support",dispatch:false,
    runs:["success","failure","cancelled"].map((status,index)=>({
      id:String(103-index),attempt:1,status,sha:["aaf801dc","df850b41","3b4458ac"][index],
      pr:23-index,created:""
    }))
  } : feed;
  return <section className="card">
    <h2>GitHub workflow runs</h2>
    {error && <p role="alert">{error} {feed && "Showing the previous sync."}</p>}
    {!feed && !error && <p>Checking repository configuration…</p>}
    {feed?.repo===null && <p>No GitHub App linked. Configure this project on the API server to sync workflow results.</p>}
    {feed?.repo===null && <button className="btn-secondary" onClick={()=>setPreview(!preview)}>
      {preview?"Close sample":"Preview sample runs"}
    </button>}
    {sample && <p>Sample data only. No GitHub requests or evaluations are triggered.</p>}
    {visible?.repo && <>
      {!sample && <p><a href={"https://github.com/"+visible.repo+"/actions/workflows/evalops.yml"}>{visible.repo} / evalops.yml ↗</a></p>}
      {visible.dispatch && <button disabled={busy} onClick={dispatch}>Run on main</button>}
      {message && <p role="status">{message}</p>}
      {!visible.runs.length && <p>No workflow runs found.</p>}
      {visible.runs.map(run=>{
        const match=!sample && evaluations.find(e=>{
          const m=JSON.parse(e.ciMetadata || "{}");
          return m.repository?.toLowerCase()===visible.repo?.toLowerCase() && m.runId===run.id &&
            Number(m.attempt || 1)===run.attempt;
        });
        const repo="https://github.com/"+visible.repo;
        return <div key={run.id} style={{display:"flex",gap:16,alignItems:"center",flexWrap:"wrap",padding:"16px 0",borderBottom:"1px solid #35415d"}}>
          {sample ? <span>Sample PR #{run.pr}</span> : <a href={repo+"/actions/runs/"+run.id}>Run {run.id} · attempt {run.attempt} ↗</a>}
          {!sample && run.pr && <a href={repo+"/pull/"+run.pr}>PR #{run.pr}</a>}
          <code>{run.sha.slice(0,8)}</code>
          <strong style={{color:run.status==="success"?"#6de4ba":run.status==="failure"?"#ff9292":"#b6c0d9"}}>{run.status}</strong>
          {sample && run.status!=="cancelled" ? <span>{run.status==="success"?"100% · Passed":"50% · Regression"}</span> : match ? <a style={{color:"#98bcff"}} href={"/projects/"+id+"/experiments/"+match.id}>
            Evaluation · {match.qualityScore==null?match.status:match.qualityScore.toFixed(1)+"%"} ↗
          </a>:<small>No linked evaluation</small>}
          {!sample && <small>{new Date(run.created).toLocaleString()}</small>}
        </div>;
      })}
    </>}
    <details style={{marginTop:16}}>
      <summary>Set up a client repository</summary>
      <p>Use the published action’s reviewed commit SHA. Save the workflow under .github/workflows/evalops.yml and adapt the response job to run your application.</p>
      <label>Action commit SHA<input value={sha} placeholder="40 hexadecimal characters" onChange={e=>setSha(e.target.value.trim())}/></label>
      <button disabled={!/^[a-f0-9]{40}$/i.test(sha)} onClick={()=>{
        const a=document.createElement("a");
        a.href=URL.createObjectURL(new Blob([makeWorkflow(sha)],{type:"text/yaml"}));
        a.download="evalops.yml";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);
      }}>Download workflow</button>
      <p>Set EVALOPS_DATASET_ID as a repository variable. Add EVALOPS_API_URL, EVALOPS_PROJECT_ID and EVALOPS_CI_TOKEN to the protected evalops-review environment.</p>
    </details>
  </section>;
}
