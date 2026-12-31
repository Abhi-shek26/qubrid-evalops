const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const {execFile} = require("node:child_process");
const run = require("node:util").promisify(execFile);
const {mkdtempSync,readFileSync} = require("node:fs");
const path = require("node:path");

test("bundled action sends demo answers and distinguishes a regression from a worker error",async t=>{
  const cwd = mkdtempSync(path.join(require("node:os").tmpdir(),"evalops-demo-"));
  await run(process.execPath,[path.resolve("examples/support/run.cjs")],{cwd});
  const rows=JSON.parse(readFileSync(path.join(cwd,"responses.json"),"utf8"));
  assert.equal(rows[0].output,"30 days");
  const requests=[];
  const server=http.createServer(async(req,res)=>{
    let data;
    if(req.method==="POST"){
      let body="";
      for await(const chunk of req) body+=chunk;
      requests.push(JSON.parse(body));
      data={experimentId:requests.length};
    }else{
      data=[
        {status:"COMPLETED",regressionDelta:0},
        {status:"FAILED",qualityScore:50,regressionDelta:-50},
        {status:"FAILED",errorMessage:"Failed"}
      ][Number(req.url.split("/").pop())-1];
    }
    res.setHeader("Content-Type","application/json");
    res.end(JSON.stringify({data}));
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  t.after(()=>server.close());
  const env={SystemRoot:process.env.SystemRoot, PATH:process.env.PATH,
    "INPUT_API-URL":"http://127.0.0.1:"+server.address().port,
    "INPUT_PROJECT-ID":"project","INPUT_DATASET-ID":"dataset","INPUT_CI-TOKEN":"mock",
    "INPUT_RESPONSES-FILE":"responses.json",GITHUB_REPOSITORY:"example/demo",GITHUB_RUN_ID:"123"};
  const invoke=()=>run(process.execPath,[path.resolve("github-action/dist/index.js")],{cwd,env,timeout:15000});
  const results=await Promise.allSettled([invoke(),invoke(),invoke()]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  const errors=results.filter(r=>r.status==="rejected").map(r=>r.reason.stdout).join(" ");
  assert.match(errors,/regression failed/);
  assert.match(errors,/execution failed/);
  assert.deepEqual(requests[0].outputs,rows);
  assert.equal(requests[0].runId,"123");
  assert.equal(requests[0].useCache,false);
});
