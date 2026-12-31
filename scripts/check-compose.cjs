// Checks configuration without starting containers. Add --live to probe an already running review stack.
const assert=require("node:assert/strict");
const {execFileSync}=require("node:child_process");
const {existsSync}=require("node:fs");
const compose=(...args)=>execFileSync("docker",["compose","-f","compose.review.yml",...args],{encoding:"utf8"});
async function main(){
  const {services,secrets}=JSON.parse(compose("config","--format","json"));
  for(const name of ["redis","sql","setup","worker","api","web"])assert.ok(services[name],name);
  for(const secret of Object.values(secrets))assert.ok(existsSync(secret.file),"Missing secret. Run npm run compose:prepare");
  for(const [name,service] of Object.entries(services)){
    for(const port of service.ports||[]){
      assert.ok(["api","web"].includes(name));
      assert.equal(port.host_ip,"127.0.0.1");
      assert.equal(String(port.published),name==="web"?"3100":"5100");
    }
    for(const {source} of service.secrets||[]){
      if(source==="sql_admin")assert.ok(["sql","setup"].includes(name));
      if(source==="jwt")assert.equal(name,"api");
      if(source==="provider")assert.equal(name,"worker");
    }
  }
  console.log("Compose configuration, secret files and port isolation OK");
  if(!process.argv.includes("--live"))return;
  for(const name of ["sql","redis","api","worker","web"]){
    const id=compose("ps","-q",name).trim();
    assert.ok(id,name+" is not running");
    const state=execFileSync("docker",["inspect","--format","{{.State.Health.Status}}",id],{encoding:"utf8"});
    assert.equal(state.trim(),"healthy",name);
  }
  const probe=path=>fetch("http://127.0.0.1:"+path,{signal:AbortSignal.timeout(5000)});
  const ready=await probe("5100/api/v1/ready");
  assert.equal(ready.status,200);
  assert.deepEqual((await ready.json()).checks,{sql:true,redis:true,worker:true});
  assert.equal((await probe("5100/api/v1/projects")).status,401);
  const guest=await probe("3100/demo");
  assert.equal(guest.status,200);
  assert.match(await guest.text(),/TechStore support/);
  console.log("Live container health, access control and guest page OK");
}
main().catch(err=>{console.error(err.message);process.exitCode=1});
