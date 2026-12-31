"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import GithubRuns from "../../../../components/GithubRuns";
import ProjectNav from "../../../../components/ProjectNav";
import { apiFetch } from "../../../../lib-api";
import { useRequireAuth } from "../../../../lib/useRequireAuth";

type Settings = {model:string; systemPrompt:string; allowedQualityDrop:number};
type Dataset = {id:string; name:string; version:number};
type Run = {id:string; name:string; ciMetadata:string|null; status:string;
  errorMessage:string|null; regressionDelta:number|null; qualityScore:number|null};

export default function Integration() {
  const {id} = useParams<{id:string}>();
  const {user} = useRequireAuth();
  const router = useRouter();
  const base = "/api/v1/projects/"+id;
  const [settings, setSettings] = useState<Settings>();
  const [datasets, setDatasets] = useState<Dataset[]>([]);
  const [datasetId, select] = useState("");
  const [targets, setTargets] = useState<string[]>([]);
  const [url, setUrl] = useState("");
  const [inputField, setInputField] = useState("message");
  const [outputPath, setOutputPath] = useState("data.answer");
  const [rows, setRows] = useState("");
  const [runs, setRuns] = useState<Run[]>([]);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [panel,setPanel]=useState("Application");
  const [token, setToken] = useState("");

  useEffect(()=>{
    if (!user) return;
    let active = true;
    apiFetch<Settings & {datasets:Dataset[];targets:string[]}>(base,{auth:true}).then(p=>{
      if (!active) return;
      setSettings({model:p.model, systemPrompt:p.systemPrompt ?? "", allowedQualityDrop:p.allowedQualityDrop});
      setDatasets(p.datasets);
      setTargets(p.targets ?? []);
      setUrl(p.targets?.[0] ?? "");
      try {
        const saved = JSON.parse(localStorage.getItem("evalops-target-"+id) ?? "null");
        if (saved && p.targets.includes(saved.url)) {
          setUrl(saved.url); setInputField(saved.inputField); setOutputPath(saved.outputPath);
        }
      } catch { /* Ignore unavailable local preferences. */ }
      select(p.datasets[0]?.id ?? "");
    }).catch(e=>setNotice(e.message));
    const refresh = () => apiFetch<Run[]>(base+"/experiments",{auth:true})
      .then(data=>{if(active) setRuns(data.filter(r=>r.ciMetadata));})
      .catch(e=>{if(active) setNotice(e.message)});
    refresh();
    const timer = setInterval(refresh,15000);
    return ()=>{active=false;clearInterval(timer)};
  },[base,user]);

  async function change(task:()=>Promise<void>) {
    setNotice(""); setBusy(true);
    try { await task(); }
    catch(e) {setNotice(e instanceof Error ? e.message : "Request failed");}
    finally {setBusy(false);}
  }

  return <main>
    <ProjectNav projectId={id} active="integration"/>
    <h1>Settings & CI</h1>
    <div className="switcher integration-tools">
      {["Application","GitHub","Model settings"].map(name=><button key={name} aria-pressed={panel===name} onClick={()=>{
        setPanel(name);setNotice("");setToken("");
      }}>{name}</button>)}
    </div>
    {notice && <p role="status">{notice}</p>}
    {panel==="Application" && <form className="card" onSubmit={event=>{
      event.preventDefault();
      change(async()=>{
        const target = {url,inputField,outputPath};
        const run = await apiFetch<{id:string}>(base+"/evaluations",{
          auth:true,method:"POST",body:JSON.stringify({datasetId,target,useCache:false,name:"API · "+new URL(url).pathname.slice(0,90)})
        });
        try {localStorage.setItem("evalops-target-"+id,JSON.stringify(target));} catch {}
        router.push("/projects/"+id+"/experiments/"+run.id);
      });
    }}>
      <h2>Test an application API</h2>
      <p>Send each dataset input to an approved endpoint and score the returned answer.</p>
      <label>Dataset<select required value={datasetId} onChange={e=>select(e.target.value)}>
        {datasets.map(d=><option key={d.id} value={d.id}>{d.name} · v{d.version}</option>)}
      </select></label>
      <label>POST endpoint<select required value={url} onChange={e=>setUrl(e.target.value)}>
        {targets.map(t=><option key={t} value={t}>{t}</option>)}
      </select></label>
      {!targets.length && <p>Enable a destination in EVALOPS_TARGETS for this project and restart the services.</p>}
      <div className="grid">
        <label>Request field<input required value={inputField} onChange={e=>setInputField(e.target.value)}/></label>
        <label>Response path<input required value={outputPath} onChange={e=>setOutputPath(e.target.value)}/></label>
      </div>
      <p><small>Example payload </small><code>{JSON.stringify({[inputField]:"Return period?"})}</code></p>
      <button disabled={busy||!datasetId||!url}>Run API evaluation</button>
    </form>}
    {panel==="GitHub" && <>
    {user && <GithubRuns id={id} evaluations={runs}/>}
    <section className="card">
      <h2>GitHub evaluations</h2>
      <p>Updated every 15 seconds. Open GitHub for the full workflow result.</p>
      {!runs.length && <small>No CI experiments yet. Workflows that stop before submission do not appear here.</small>}
      {runs.map(run=>{
        const meta = JSON.parse(run.ciMetadata!);
        return <div key={run.id} style={{display:"flex",gap:16,flexWrap:"wrap",padding:"14px 0",borderTop:"1px solid #35415d"}}>
          <a className="btn-secondary btn-sm" href={"/projects/"+id+"/experiments/"+run.id}>{run.name}</a>
          <span>{meta.repository} {meta.commitSha?.slice(0,8)}</span>
          <strong style={{color:run.status==="FAILED"?"#ff9292":"#b6c0d9"}}>
            {run.errorMessage?"Execution error":run.status==="FAILED"?"Evaluation failed":run.status}
          </strong>
          {run.qualityScore!=null && <span>{run.qualityScore.toFixed(2)}% quality</span>}
          {run.regressionDelta!=null && <span>{run.regressionDelta.toFixed(2)} pp</span>}
          {meta.repository && meta.runId && <a style={{color:"#98bcff"}} href={"https://github.com/"+meta.repository+"/actions/runs/"+meta.runId}>View workflow ↗</a>}
        </div>;
      })}
    </section>
    </>}
    {panel==="Model settings" && settings && <form className="card" onSubmit={e=>{
      e.preventDefault();
      change(async()=>{
        await apiFetch(base+"/settings",{auth:true,method:"PATCH",body:JSON.stringify(settings)});
        setNotice("Settings saved for future evaluations.");
      });
    }}>
      <h2>Evaluation settings</h2>
      <div className="grid">
        <label>Model<input required maxLength={1000} value={settings.model} onChange={e=>setSettings({...settings,model:e.target.value})}/></label>
        <label>Allowed quality drop (percentage points)<input required type="number" step="0.01" min="0" max="100" value={settings.allowedQualityDrop} onChange={e=>setSettings({...settings,allowedQualityDrop:Number(e.target.value)})}/></label>
      </div>
      <label>System prompt<textarea rows={4} maxLength={1000} value={settings.systemPrompt} onChange={e=>setSettings({...settings,systemPrompt:e.target.value})}/></label>
      <button disabled={busy}>Save settings</button>
    </form>}
    {panel==="Application" && <section className="card">
      <h2>Test application responses</h2>
      <p>Paste one input and output per test case. The worker scores these answers directly. Usage and latency cover judging only.</p>
      <label>Dataset<select value={datasetId} onChange={e=>select(e.target.value)}>
        {datasets.map(d=><option key={d.id} value={d.id}>{d.name} · v{d.version}</option>)}
      </select></label>
      <label>Responses (JSON)<textarea rows={5} placeholder={'[{"input":"Return period?","output":"30 days"}]'} value={rows} onChange={e=>setRows(e.target.value)}/></label>
      <button disabled={busy||!datasetId||!rows} onClick={()=>change(async()=>{
        const outputs=JSON.parse(rows);
        if (!Array.isArray(outputs)) throw new Error("Expected a JSON array.");
        const run=await apiFetch<{id:string}>(base+"/evaluations",{auth:true,method:"POST",body:JSON.stringify({datasetId,outputs,name:"Application responses",useCache:false})});
        router.push("/projects/"+id+"/experiments/"+run.id);
      })}>Evaluate responses</button>
    </section>}
    {panel==="GitHub" && <section className="card">
      <h2>Connect a repository</h2>
      <ol className="setup">
        <li>Choose the dataset and approve a baseline in Experiments.</li>
        <li>Give the project ID to your server administrator to link the GitHub App.</li>
        <li>Save the token as a protected GitHub environment secret. Download the workflow above.</li>
      </ol>
      <label>CI dataset<select value={datasetId} onChange={e=>select(e.target.value)}>
        {datasets.map(d=><option key={d.id} value={d.id}>{d.name} · v{d.version}</option>)}
      </select></label>
      <p>Set a successful experiment as baseline in Experiments. Use these values in your repository.</p>
      <p>Project ID <code>{id}</code></p><p>Dataset ID <code>{datasetId || "Select a dataset above"}</code></p>
      <button disabled={busy} onClick={()=>{
        if (!confirm("Replace the current CI token? Existing workflows will need the new token.")) return;
        change(async()=>{
          const data=await apiFetch<{token:string}>(base+"/ci-token",{method:"POST",auth:true,body:"{}"});
          setToken(data.token);
        });
      }}>Generate or rotate CI token</button>{" "}
      <button className="btn-secondary" disabled={busy} onClick={()=>{
        if (!confirm("Revoke this project's CI token?")) return;
        change(async()=>{
          await apiFetch(base+"/ci-token",{method:"DELETE",auth:true});
          setToken("");setNotice("Token revoked.");
        });
      }}>Revoke token</button>
      {token && <label>Copy once into EVALOPS_CI_TOKEN<input readOnly value={token} onFocus={e=>e.target.select()}/><button onClick={()=>setToken("")}>Hide</button></label>}
    </section>}
  </main>;
}
