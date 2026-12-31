"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { apiFetch } from "../../../lib-api";
import ProjectNav from "../../../components/ProjectNav";

type Trend = {
  experimentId: string;
  name: string;
  model: string;
  status: string;
  createdAt: string;
  qualityScore?: number | null;
  passRate?: number | null;
  avgLatencyMs?: number | null;
  totalTokens?: number | null;
  totalCostUsd?: number | null;
  cacheHitRate?: number | null;
  cacheMissRate?: number | null;
  cachedInputTokens?: number | null;
  estimatedCostSavedUsd?: number | null;
  regressionDelta?: number | null;
  regressionPassed?: boolean | null;
};

type EvaluatorTrend = {
  type: string;
  averageScore: number;
  passRate: number;
  totalEvaluations: number;
  points: Array<{
    experimentId: string;
    experimentName: string;
    createdAt: string;
    score: number;
    passed: boolean;
  }>;
};

type RegressionHistory = {
  experimentId: string;
  name: string;
  model: string;
  createdAt: string;
  qualityScore?: number | null;
  regressionDelta?: number | null;
  regressionPassed?: boolean | null;
  allowedQualityDrop: number;
  status: string;
};

type ModelComparison = {
  model: string;
  runs: number;
  averageQuality: number;
  averagePassRate: number;
  averageLatencyMs: number;
  totalCostUsd: number;
  averageCostUsd: number;
  totalTokens: number;
};

type Analytics = {
  summary: {
    totalRuns: number;
    completedRuns: number;
    failedRuns: number;
    averageQuality: number;
    averageLatencyMs: number;
    totalCostUsd: number;
    totalTokens: number;
    latestQuality: number | null;
    baselineQuality: number | null;
    regressionPassed: number;
    regressionFailed: number;
  };
  trends: Trend[];
  regressionHistory: RegressionHistory[];
  evaluatorTrends: EvaluatorTrend[];
  modelComparison: ModelComparison[];
};

type Info={name:string;description?:string;model:string;datasets:unknown[];evaluators:unknown[]};
const pct=(n?:number|null)=>n==null?"—":Number(n.toFixed(1))+"%";
const date=(s:string)=>new Date(s).toLocaleString(undefined,{month:"short",day:"numeric",hour:"2-digit",minute:"2-digit"});
const modes={qualityScore:"Quality",passRate:"Pass rate",avgLatencyMs:"Latency"};
type Mode=keyof typeof modes;

export default function Project(){
  const {id}=useParams<{id:string}>();
  const path="/projects/"+id;
  const [info,setInfo]=useState<Info>();
  const [data,setData]=useState<Analytics>();
  const [error,setError]=useState("");
  const [mode,setMode]=useState<Mode>("qualityScore");
  const [filter,setFilter]=useState("All");
  const [limit,setLimit]=useState(10);
  useEffect(()=>{
    let alive=true;
    const url="/api/v1"+path;
    Promise.all([apiFetch<Info>(url,{auth:true}),apiFetch<Analytics>(url+"/analytics",{auth:true})])
      .then(([p,d])=>{if(alive){setInfo(p);setData(d);}}).catch(e=>{if(alive)setError(e.message)});
    return ()=>{alive=false};
  },[path]);
  const nav=<ProjectNav projectId={id} active="overview"/>;
  if(!data||!info)return <main>{nav}<p role="status">{error||"Loading project…"}</p></main>;
  const {summary,trends}=data;
  const scored=trends.filter(t=>t.qualityScore!=null);
  const points=scored.filter(t=>t[mode]!=null && !(mode==="avgLatencyMs"&&t.model==="Client application")).slice(-12);
  const ceiling=mode==="avgLatencyMs"?Math.max(1,...points.map(t=>t.avgLatencyMs||0)):100;
  const metric=(n:number)=>mode==="avgLatencyMs"?Math.round(n)+" ms":pct(n);
  const rows=trends.slice().reverse().filter(t=>filter==="All"||(filter==="Failed"?t.status==="FAILED":t.regressionDelta!=null));
  const last=scored.at(-1);
  return <main>{nav}
    <div className="split heading">
      <div><div className="eyebrow">Project overview</div><h1>{info.name}</h1>
        {info.description&&<p>{info.description}</p>}
        <div className="shortcuts"><span>{info.model}</span>
          <Link href={path+"/datasets"}>{info.datasets.length} dataset{info.datasets.length===1?"":"s"}</Link>
          <Link href={path+"/evaluators"}>{info.evaluators.length} evaluator{info.evaluators.length===1?"":"s"}</Link>
        </div>
      </div>
      <Link className="btn" href={path+"/experiments"}>Run evaluation →</Link>
    </div>
    <section className="metrics">
      <div><small>Experiments</small><strong>{summary.totalRuns}</strong><small>{summary.completedRuns} completed · {summary.failedRuns} failed</small></div>
      <div><small>Latest score</small><strong>{pct(last?.qualityScore)}</strong><small>Average {scored.length?pct(summary.averageQuality):"—"}</small></div>
      <div><small>Regressions</small><strong className={summary.regressionFailed?"bad":""}>{summary.regressionFailed}</strong><small>{summary.regressionPassed+summary.regressionFailed} baseline checks</small></div>
      <div><small>Estimated cost</small><strong>{summary.totalCostUsd?"$"+Number(summary.totalCostUsd.toFixed(6)):"—"}</strong><small>{summary.totalTokens.toLocaleString()} tokens recorded</small></div>
    </section>
    <div className="insights">
      <section className="card">
        <div className="split"><h2>Run history</h2><div className="switcher">
          {(Object.keys(modes) as Mode[]).map(k=><button key={k} aria-pressed={mode===k} onClick={()=>setMode(k)}>{modes[k]}</button>)}
        </div></div>
        {!points.length?<p>No measurements yet. Run a dataset to see results.</p>:<>
          <div className="plot" style={{gridTemplateColumns:"repeat("+points.length+",1fr)"}}>
            {points.map((t,i)=>{
              const value=t[mode]!;
              const label=t.name+" · "+date(t.createdAt)+" · "+metric(value)+" · "+t.status;
              return <Link key={t.experimentId} href={path+"/experiments/"+t.experimentId} title={label} aria-label={label}>
                <div className={"column "+t.status} style={{height:Math.max(1,value/ceiling*100)+"%"}}><b>{metric(value)}</b></div>
                <small>{i+1}</small>
              </Link>;
            })}
          </div>
          <div className="split legend"><small>{date(points[0].createdAt)} → {date(points[points.length-1].createdAt)}</small>
            <small><span className="good">● Completed</span>　<span className="bad">● Failed</span></small></div>
          <small>Last {points.length} measured runs · Select a bar to inspect the answers.</small>
        </>}
      </section>
      <section className="card"><h2>Evaluator scores</h2>
        {!data.evaluatorTrends.length&&<p>No scored checks yet.</p>}
        {data.evaluatorTrends.map(e=><div className="measure" key={e.type}>
          <div className="split"><span>{e.type.replaceAll("_"," ")}</span><strong>{pct(e.averageScore)}</strong></div>
          <meter min="0" max="100" value={e.averageScore}/><small>{e.totalEvaluations} checks · {pct(e.passRate)} passed</small>
        </div>)}
        <Link className="accent" href={path+"/evaluators"}>Manage evaluators →</Link>
      </section>
    </div>
    <section className="card">
      <div className="split"><h2>Experiments</h2><div className="switcher">
        {["All","Failed","Baseline checks"].map(k=><button key={k} aria-pressed={filter===k} onClick={()=>{setFilter(k);setLimit(10)}}>{k}</button>)}
      </div></div>
      <div className="scroll"><table className="runs"><thead><tr>{["Run","Status","Quality","vs. baseline","Pass rate","Started"].map(k=><th key={k}>{k}</th>)}</tr></thead>
        <tbody>{rows.slice(0,limit).map(t=><tr key={t.experimentId}>
          <td><Link href={path+"/experiments/"+t.experimentId}>{t.name} ↗</Link><small>{t.model}</small></td>
          <td><span className={"state "+t.status}>{t.status}</span></td><td>{pct(t.qualityScore)}</td>
          <td className={t.regressionPassed===false?"bad":""}>{t.regressionDelta==null?"—":(t.regressionDelta>0?"+":"")+Number(t.regressionDelta.toFixed(2))+" pp"}</td>
          <td>{pct(t.passRate)}</td><td>{date(t.createdAt)}</td>
        </tr>)}</tbody></table></div>
      {!rows.length&&<p>No matching experiments.</p>}
      {rows.length>limit&&<button onClick={()=>setLimit(limit+10)}>Show more</button>}
    </section>
    <section className="card"><div className="split"><h2>Model averages</h2><Link className="accent" href={path+"/compare"}>Compare individual runs →</Link></div>
      <div className="scroll"><table className="runs"><thead><tr>{["Source","Runs","Quality","Pass rate","Avg. latency","Total tokens","Est. cost"].map(k=><th key={k}>{k}</th>)}</tr></thead>
        <tbody>{data.modelComparison.map(m=><tr key={m.model}><td>{m.model}</td><td>{m.runs}</td><td>{pct(m.averageQuality)}</td><td>{pct(m.averagePassRate)}</td>
          <td>{m.averageLatencyMs?Math.round(m.averageLatencyMs)+" ms":"—"}</td><td>{m.totalTokens.toLocaleString()}</td><td>{m.totalCostUsd?"$"+m.totalCostUsd.toFixed(6):"—"}</td></tr>)}</tbody>
      </table></div>
    </section>
  </main>;
}
