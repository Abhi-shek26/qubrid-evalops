"use client";

import { useState } from "react";
import Link from "next/link";
import { cases, evaluate, runs } from "../../lib/guest";
import "./demo.css";

export default function Demo(){
  const [selected,select]=useState(1);
  const [drop,setDrop]=useState(2);
  const current=evaluate(selected,drop);
  const failed=cases.filter((c,i)=>current.answers[i]!==c.expected).length;
  return <main className="guest">
    <div className="split heading">
      <div><div className="eyebrow">Guest demo · Read only</div>
        <h1>TechStore support</h1>
        <p>See how one incorrect answer changes a pull request check.</p>
      </div>
      <button className="btn-secondary" onClick={()=>{select(1);setDrop(2)}}>Reset demo</button>
    </div>
    <div className="demo-runs" aria-label="Sample experiments">
      {runs.map((r,i)=>{
        const run=evaluate(i,drop);
        return <button key={r.version} className="btn-secondary" aria-pressed={i===selected} onClick={()=>select(i)}>
          <span className="split"><small>{r.version} · {r.model}</small>
            <strong className={run.passed?"good":"bad"}>{run.quality}%</strong>
          </span>
          <span className="run-label">{r.name}</span>
          <span className="track"><span className={run.passed?"pass":"miss"} style={{width:run.quality+"%"}}/></span>
          <small>{r.ms} ms · ${r.usd.toFixed(3)} per run</small>
        </button>;
      })}
    </div>
    <div className="insights">
      <section className="card">
        <div className="split"><h2>Answer comparison</h2><small>Exact match · {cases.length-failed}/{cases.length} correct</small></div>
        {cases.map((c,i)=>{
          const ok=c.expected===current.answers[i];
          return <article className="answer" key={c.input}>
            <div className="split"><h3>{c.input}</h3><span className={"state "+(ok?"COMPLETED":"FAILED")}>{ok?"Match":"Mismatch"}</span></div>
            <div className="answers">
              <div><small>Expected</small><strong>{c.expected}</strong></div>
              <div><small>{current.version} answer</small><strong className={ok?"good":"bad"}>{current.answers[i]}</strong></div>
            </div>
          </article>;
        })}
      </section>
      <section className="card">
        <div className="eyebrow">Simulated CI decision</div>
        <div aria-live="polite">
          <h2 className={current.passed?"good":"bad"}>{selected===0?"Baseline":current.passed?"Check passed":"Check failed"}</h2>
          <p>{selected===0?"This approved run sets the reference score at 100%.":current.delta===0?
            "Both answers match the baseline. The corrected prompt restores the return period to 30 days.":
            "Quality fell by 50 percentage points. The model doubled the return period."}</p>
          <div className="split"><span>Quality score</span><strong>{current.quality}%</strong></div>
          <div className="split"><span>Minimum required</span><strong>{100-drop}%</strong></div>
        </div>
        <label className="gate">Allowed drop · {drop} percentage points
          <input type="range" min="0" max="50" step="1" value={drop} onChange={e=>setDrop(Number(e.target.value))}/>
        </label>
        <small>Adjust the limit to see when CI would allow a regression. The answers stay the same.</small>
      </section>
    </div>
    <div className="split">
      <small>Sample models, timings and costs. Changes stay in this tab. No API key or GitHub connection required.</small>
      <Link className="accent" href="/register">Create a workspace →</Link>
    </div>
  </main>;
}
