const test=require("node:test");
const assert=require("node:assert/strict");
const express=require("express");
const jwt=require("jsonwebtoken");
const {randomBytes}=require("node:crypto");
const {requestLog,rateLimit,readiness}=require("../apps/api/src/middleware/operations.ts");
process.env.JWT_SECRET=randomBytes(32).toString("hex");
const {auth}=require("../apps/api/src/middleware/auth.ts");

async function serve(t,app){
  const server=await new Promise(resolve=>{
    const s=app.listen(0,"127.0.0.1",()=>resolve(s));
  });
  t.after(()=>server.close());
  return "http://127.0.0.1:"+server.address().port;
}

test("rate limit returns retry delay and fails closed if Redis is down",async t=>{
  const app=express();
  let count=0,down=false;
  const store={eval:async()=>{if(down)throw Error("private details");return [++count,36]}};
  app.post("/test",rateLimit(store,"test",1),(_,res)=>res.sendStatus(204));
  const api=await serve(t,app);
  const send=()=>fetch(api+"/test",{method:"POST"});
  assert.equal((await send()).status,204);
  const limited=await send();
  assert.equal(limited.status,429);
  assert.equal(limited.headers.get("Retry-After"),"36");
  down=true;
  assert.equal((await send()).status,503);
});
test("readiness distinguishes unhealthy dependencies without disclosing errors",async t=>{
  const app=express();
  let ok=false;
  app.get("/",readiness({worker:async()=>ok,sql:async()=>{if(!ok)throw Error("private");return true}}));
  const api=await serve(t,app);
  const bad=await fetch(api);
  assert.equal(bad.status,503);
  assert.deepEqual((await bad.json()).checks,{worker:false,sql:false});
  ok=true;
  assert.equal((await fetch(api)).status,200);
});
test("session requires expiring HS256 JWT with user identity",async t=>{
  const app=express();
  app.get("/",auth,(_,res)=>res.sendStatus(204));
  const api=await serve(t,app);
  for(const [claims,alg,status] of [
    [{userId:"owner",exp:Math.floor(Date.now()/1000)+3600},"HS256",204],
    [{userId:"owner"},"HS256",401],
    [{exp:Math.floor(Date.now()/1000)+3600},"HS256",401],
    [{userId:"owner",exp:Math.floor(Date.now()/1000)+3600},"HS384",401],
    [{userId:"owner",exp:1},"HS256",401]
  ]){
    const token=jwt.sign(claims,process.env.JWT_SECRET,{algorithm:alg});
    assert.equal((await fetch(api,{headers:{Authorization:"Bearer "+token}})).status,status);
  }
});
test("request log excludes credentials, query parameters, payload and private path values",async t=>{
  const app=express();
  const logs=[];
  t.mock.method(console,"log",s=>logs.push(s));
  app.use(requestLog);
  app.post("/user/:id",(_,res)=>res.sendStatus(204));
  const api=await serve(t,app);
  const response=await fetch(api+"/user/PRIVATE?query=PRIVATE",{method:"POST",body:"PRIVATE",headers:{Authorization:"Bearer PRIVATE"}});
  assert.equal(logs.length,1);
  assert.ok(!logs[0].includes("PRIVATE"));
  assert.equal(JSON.parse(logs[0]).id,response.headers.get("X-Request-ID"));
});
