const {test}=require("node:test");
const assert=require("node:assert/strict");
const crypto=require("node:crypto");
const {validSignature,projectBinding,githubRuns,cacheKey}=require("../apps/api/src/lib/github.ts");
const {makeWorkflow}=require("../apps/web/lib/workflow.ts");
const binding={repo:"example/demo",installation:"345",dispatch:true};
const fixture={workflow_runs:[{id:11,status:"completed",conclusion:"cancelled",run_attempt:2,
  head_sha:"a".repeat(40),created_at:"2026-12-29",pull_requests:[{number:8}]}]};

test("workflow is pinned and isolates response generation from scoring",()=>{
  const sha="a".repeat(40);
  const yaml=makeWorkflow(sha);
  assert.match(yaml,/workflow_dispatch:/);
  assert.ok(yaml.includes("github-action@"+sha));
  assert.ok(!yaml.split("  score:")[0].includes("secrets."));
  assert.throws(()=>makeWorkflow("main"));
});
test("repository grants fail closed",()=>{
  process.env.EVALOPS_GITHUB_PROJECTS=JSON.stringify({p:binding});
  assert.equal(projectBinding("other"),null);
  assert.deepEqual(projectBinding("p"),binding);
  assert.equal(cacheKey(binding),cacheKey({...binding,repo:"Example/Demo"}));
});
test("signed webhook uses unmodified request bytes",()=>{
  const body=Buffer.from('{"a":1}');
  const sig="sha256="+crypto.createHmac("sha256","local").update(body).digest("hex");
  assert.ok(validSignature(body,sig,"local"));
  assert.ok(!validSignature(Buffer.from("{}"),sig,"local"));
  assert.ok(!validSignature(body,"","local"));
  assert.ok(!validSignature(body,sig,""));
});
test("GitHub App narrows installation permissions and tracks cancelled attempts",async t=>{
  process.env.EVALOPS_GITHUB_APP_ID="123";
  process.env.EVALOPS_GITHUB_PRIVATE_KEY=crypto.generateKeyPairSync("rsa",{modulusLength:2048})
    .privateKey.export({type:"pkcs8",format:"pem"});
  const requests=[];
  t.mock.method(global,"fetch",async(url,init)=>{
    requests.push([url,init.body && JSON.parse(init.body)]);
    if (url.endsWith("/access_tokens")) return Response.json({token:"fixture"});
    if (url.endsWith("/dispatches")) return new Response(null,{status:204});
    return Response.json(fixture);
  });
  const [row]=await githubRuns(binding);
  assert.equal(row.status,"cancelled");
  assert.equal(row.pr,8);
  assert.equal(row.attempt,2);
  assert.deepEqual(requests[0][1],{repositories:["demo"],permissions:{actions:"read"}});
  await assert.rejects(githubRuns({...binding,dispatch:false},true),/disabled/);
  await githubRuns(binding,true);
  assert.equal(requests[2][1].permissions.actions,"write");
  assert.deepEqual(requests[3][1],{ref:"main"});
});
test("webhook invalidates cache only on signed events and access is owner scoped",async t=>{
  const fake=(name,exports)=>{
    const id=require.resolve(name);
    require.cache[id]={id,filename:id,loaded:true,exports};
  };
  const removed=[];
  fake("../apps/api/src/lib/redis.ts",{redis:{del:async key=>removed.push(key)}});
  fake("../apps/api/src/middleware/auth.ts",{auth:(req,res,next)=>{req.userId="owner";next()}});
  fake("../apps/api/src/lib/prisma.ts",{prisma:{project:{findFirst:async({where})=>where.id==="mine"&&where.userId==="owner"?{}:null}}});
  process.env.GITHUB_WEBHOOK_SECRET="testing";
  const app=require("express")();
  app.use(require("../apps/api/src/routes/github.ts").default);
  const server=app.listen(0,"127.0.0.1");
  await new Promise(resolve=>server.once("listening",resolve));
  t.after(()=>server.close());
  const base="http://127.0.0.1:"+server.address().port;
  const body=JSON.stringify({repository:{full_name:binding.repo},installation:{id:345}});
  const post=signature=>fetch(base+"/webhook",{method:"POST",body,headers:{
    "content-type":"application/json","x-github-event":"workflow_run","x-hub-signature-256":signature}});
  assert.equal((await post("bad")).status,401);
  assert.equal(removed.length,0);
  assert.equal((await post("sha256="+crypto.createHmac("sha256","testing").update(body).digest("hex"))).status,204);
  assert.deepEqual(removed,[cacheKey(binding)]);
  assert.equal((await fetch(base+"/other/runs")).status,404);
  assert.equal((await fetch(base+"/mine/runs",{method:"POST"})).status,409);
});
