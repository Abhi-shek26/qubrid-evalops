"use client";

import {useEffect,useState} from "react";
import {useParams} from "next/navigation";
import {apiFetch} from "../../../../lib-api";
import {useRequireAuth} from "../../../../lib/useRequireAuth";
import ProjectNav from "../../../../components/ProjectNav";

type Variant={model:string;systemPrompt:string;inputCostPerMillion:number;outputCostPerMillion:number};
type Project=Variant & {datasets:{id:string;name:string;version:number}[]};
type Run={id:string;name:string;datasetId:string;status:string;model:string;createdAt:string;
  suiteId?:string;promptVersion?:string;prompt?:string|null;qualityScore:number|null;passRate:number|null;totalCostUsd:number;
  priced:boolean;errorMessage?:string;report?:{p95Ms:number|null;failures:string[]};
  results:{testCaseId:string;actualOutput:string;latencyMs:number|null;testCase:{input:string}}[]};
const fields={minQuality:"Minimum quality (%)",minPassRate:"Minimum pass rate (%)",maxP95Ms:"Maximum P95 (ms)",maxCostUsd:"Maximum estimated USD per run"};
const blank={model:"",systemPrompt:"",inputCostPerMillion:0,outputCostPerMillion:0};
function p95(run:Run){
  const values=run.results.map(r=>r.latencyMs).filter((n):n is number=>n!=null).sort((a,b)=>a-b);
  return values.length===run.results.length ? values[Math.ceil(values.length*.95)-1] : null;
}
export default function Compare(){
  const {id}=useParams<{id:string}>();
  const {user}=useRequireAuth();
  const base="/api/v1/projects/"+id;
  const [project,setProject]=useState<Project>();
  const [datasetId,choose]=useState("");
  const [history,setHistory]=useState<Run[]>([]);
  const [selected,select]=useState<string[]>([]);
  const [runs,show]=useState<Run[]>([]);
  const [variants,setVariants]=useState<Variant[]>([]);
  const [limits,setLimits]=useState<Record<string,string>>({});
  const [error,warn]=useState("");
  const [busy,working]=useState(false);
  const detail=(key:string)=>apiFetch<Run>(base+"/experiments/"+key,{auth:true});
  useEffect(()=>{
    if(!user)return;
    let alive=true;
    Promise.all([apiFetch<Project>(base,{auth:true}),apiFetch<Run[]>(base+"/experiments",{auth:true})])
      .then(([p,list])=>{
        if(!alive)return;
        const first=list[0]?.datasetId || p.datasets[0]?.id || "";
        setProject(p);setHistory(list);choose(first);
        select(list.filter(r=>r.datasetId===first).slice(0,2).map(r=>r.id));
        const v={model:p.model,systemPrompt:p.systemPrompt||"",inputCostPerMillion:p.inputCostPerMillion,outputCostPerMillion:p.outputCostPerMillion};
        setVariants([v,{...v,model:""}]);
      }).catch(e=>warn(e.message));
    return ()=>{alive=false};
  },[user,base]);
  useEffect(()=>{
    let active=true;
    let timer:ReturnType<typeof setTimeout>;
    show([]);
    async function load(){
      try{
        const data=await Promise.all(selected.map(detail));
        if(!active)return;
        show(data);
        if(data.some(r=>["QUEUED","RUNNING"].includes(r.status)))timer=setTimeout(load,2500);
      }catch(e){if(active)warn((e as Error).message);}
    }
    load();
    return ()=>{active=false;clearTimeout(timer)};
  },[selected,base]);
  const list=history.filter(r=>r.datasetId===datasetId);
  const comparable=runs.length>1 && !!runs[0].suiteId && runs.every(r=>r.suiteId===runs[0].suiteId);
  const answers=runs.map(r=>new Map(r.results.map(row=>[row.testCaseId,row.actualOutput])));
  function update(i:number,change:Partial<Variant>){
    setVariants(prev=>prev.map((v,j)=>j===i?{...v,...change}:v));
  }
  async function launch(){
    if(!confirm("Run "+variants.length+" uncached evaluations? Model and judge calls may incur charges. Limits are checked after each run."))return;
    working(true);warn("");
    try{
      const data=await apiFetch<{id:string}[]>(base+"/benchmarks",{auth:true,method:"POST",body:JSON.stringify({
        datasetId,variants,limits:Object.fromEntries(Object.entries(limits).filter(([,v])=>v!=="").map(([k,v])=>[k,Number(v)]))
      })});
      select(data.map(r=>r.id));
      setHistory(await apiFetch<Run[]>(base+"/experiments",{auth:true}));
    }catch(e){warn((e as Error).message);}
    finally{working(false);}
  }
  return <main>
    <ProjectNav projectId={id} active="compare"/>
    <h1>Compare experiments</h1>
    <label>Dataset<select value={datasetId} onChange={e=>{
      choose(e.target.value);select(history.filter(r=>r.datasetId===e.target.value).slice(0,2).map(r=>r.id));
    }}>{project?.datasets.map(d=><option key={d.id} value={d.id}>{d.name} · v{d.version}</option>)}</select></label>
    {error && <p role="alert">{error}</p>}
    <details className="card">
      <summary>Choose up to five runs ({selected.length} selected)</summary>
      <button style={{marginTop:12}} onClick={()=>select([])}>Clear selection</button>
      {list.map(r=><label key={r.id} style={{display:"block"}}>
        <input type="checkbox" style={{width:"auto"}} checked={selected.includes(r.id)}
          disabled={selected.length>=5&&!selected.includes(r.id)}
          onChange={e=>select(e.target.checked?[...selected,r.id]:selected.filter(key=>key!==r.id))}/>
        {" "}{r.name} · {r.model} · {new Date(r.createdAt).toLocaleString()}
      </label>)}
    </details>
    {runs.length>1&&!comparable&&<p role="alert">Different evaluation settings or missing snapshots. Compare scores only on matching suites.</p>}
    <div className="grid">{runs.map((r,i)=><section className="card" key={r.id}>
      <small>RUN {i+1} · {r.status}</small>
      <h3 style={{overflowWrap:"anywhere"}}><a href={"/projects/"+id+"/experiments/"+r.id}>{r.name} ↗</a></h3>
      <p>{r.model}</p>
      <strong style={{fontSize:28,color:r.status==="FAILED"?"#ff9292":"#8de6c7"}}>{r.qualityScore==null?"—":r.qualityScore.toFixed(2)+"%"}</strong>
      <p>Pass rate · {r.passRate==null?"—":r.passRate.toFixed(2)+"%"}</p>
      <p>P95 · {p95(r)==null?"—":p95(r)+" ms"}</p>
      <p>Estimated USD · {r.priced&&r.qualityScore!=null?r.totalCostUsd.toFixed(6):"—"}</p>
      {r.report?.failures.map(f=><p key={f} style={{color:"#ff9292"}}>{f}</p>)}
      {r.errorMessage && <p>{r.errorMessage}</p>}
      {r.prompt!=null&&<details><summary>Prompt version {r.promptVersion}</summary><p style={{whiteSpace:"pre-wrap"}}>{r.prompt||"Empty"}</p>
        <button onClick={()=>update(0,{systemPrompt:r.prompt??""})}>Reuse in variant 1</button></details>}
    </section>)}</div>
    {comparable&&<details className="card"><summary>Compare answers by test case</summary>
      {runs[0].results.map(row=><div key={row.testCaseId}><h4>{row.testCase.input}</h4>
        <div className="grid">{runs.map((r,i)=><div key={r.id} style={{overflowWrap:"anywhere"}}>
          <small>RUN {i+1}</small><p>{answers[i].get(row.testCaseId)??"—"}</p>
        </div>)}</div></div>)}
    </details>}
    <form className="card" onSubmit={e=>{e.preventDefault();launch();}}>
      <h2>New benchmark</h2>
      <p>Use different models or change the prompt. Each variant runs on the same dataset without response caching.</p>
      <div className="grid">{variants.map((v,i)=><div key={i}>
        <h3>Variant {i+1}</h3>
        <label>Model ID<input required maxLength={200} value={v.model} onChange={e=>update(i,{model:e.target.value})}/></label>
        <label>System prompt<textarea rows={5} maxLength={10000} value={v.systemPrompt} onChange={e=>update(i,{systemPrompt:e.target.value})}/></label>
        {(["inputCostPerMillion","outputCostPerMillion"] as const).map(k=><label key={k}>{k==="inputCostPerMillion"?"Input":"Output"} USD per million tokens
          <input type="number" min="0" step="any" value={v[k]} onChange={e=>update(i,{[k]:Number(e.target.value)})}/></label>)}
        {variants.length>2&&<button type="button" onClick={()=>setVariants(variants.filter((_,j)=>i!==j))}>Remove</button>}
      </div>)}</div>
      {variants.length<5&&<button type="button" className="btn-secondary" onClick={()=>setVariants([...variants,blank])}>Add variant</button>}
      <h3>Optional thresholds</h3>
      <div className="grid">{Object.entries(fields).map(([k,label])=><label key={k}>{label}
        <input type="number" min={k==="maxP95Ms"?1:0} max={k.startsWith("min")?100:undefined} step={k==="maxP95Ms"?1:"any"} value={limits[k]??""} onChange={e=>setLimits({...limits,[k]:e.target.value})}/></label>)}</div>
      <p><small>P95 measures response latency. Cost uses the variant rates for generation and judging. Thresholds flag finished runs and do not cap spending.</small></p>
      {error && <p role="alert">{error}</p>}
      <button disabled={!datasetId||busy}>Run benchmark</button>
    </form>
  </main>;
}
