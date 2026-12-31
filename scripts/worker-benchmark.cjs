const http=require("http"),assert=require("assert/strict");
const base="http://127.0.0.1:5000/api/v1";
let token,active=0,peak=0,count=0;
const attempts=new Map();
const app=http.createServer((req,res)=>{
let raw="";req.on('data',c=>raw+=c);req.on('end',()=>{
const text=JSON.parse(raw).message;
const key=req.headers["idempotency-key"];
attempts.set(key,(attempts.get(key)||0)+1);
if(text==="case 0" && attempts.get(key)===1)return res.writeHead(503).end();
active++;count++;peak=Math.max(peak,active);
setTimeout(()=>{active--;res.end(JSON.stringify({data:{answer:text}}))},100)
})});
async function api(path,body){
const r=await fetch(base+path,{headers:{"Content-Type":"application/json",Authorization:"Bearer "+token},method:body?"POST":"GET",body:JSON.stringify(body)});
const j=await r.json();if(!r.ok)throw Error(path+" "+r.status+" "+j.message);return j.data;
}
(async()=>{
await new Promise(resolve=>app.listen(4317,"127.0.0.1",resolve));
if (!process.env.EVALOPS_REVIEW_EMAIL || !process.env.EVALOPS_REVIEW_PASSWORD)
  throw Error("Set EVALOPS_REVIEW_EMAIL and EVALOPS_REVIEW_PASSWORD for a local test user first.");
token=(await api("/auth/login",{email:process.env.EVALOPS_REVIEW_EMAIL,password:process.env.EVALOPS_REVIEW_PASSWORD})).token;
const p="/projects/"+(await api("/projects",{name:"Local worker checks",model:"offline"})).id;
const d=(await api(p+"/datasets",{name:"60 echo cases"})).id;
console.log(p,d);
await api(p+"/datasets/"+d+"/test-cases/bulk",Array.from({length:60},(_,i)=>({input:"case "+i,expectedOutput:"case "+i})));
await api(p+"/evaluators",{name:"Exact",type:"RULE",config:{exactMatch:true}});
for(const mode of ["load","cancel","invalid"]){
count=0;peak=0;attempts.clear();
const t=Date.now();
const run=await api(p+"/evaluations",{name:mode,datasetId:d,target:{url:"http://127.0.0.1:4317/chat",inputField:"message",outputPath:mode==="invalid"?"missing":"data.answer"}});
const path=p+"/experiments/"+run.id;
const s=await fetch(base+path+"/progress",{headers:{Authorization:"Bearer "+token},signal:AbortSignal.timeout(45000)});
console.log(mode,path,s.status);assert.equal(s.status,200);
let cancelled=false;
for await(const chunk of s.body){
 const msg=Buffer.from(chunk).toString();console.log(msg.trim());
 if(mode==="cancel"&&!cancelled&&msg.includes("RUNNING")){await api(path+"/cancel",{});cancelled=true}
}
const r=await api(path);
if(mode==="load"){
  assert.equal(r.qualityScore,100);
  assert.equal(r.results.length,60);
  assert.equal(attempts.size,60);
  assert.ok([...attempts.values()].includes(2));
} else if(mode==="cancel"){
  assert.equal(r.status,"CANCELLED");
  assert.ok(r.results.length<60);
} else {
  assert.equal(r.status,"FAILED");
  assert.match(r.errorMessage,/Missing application/);
}
console.log({ms:Date.now()-t,status:r.status,error:r.errorMessage,score:r.qualityScore,rows:r.results.length,peak,count,retried:[...attempts.values()].filter(n=>n>1).length});
}
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>app.close());
