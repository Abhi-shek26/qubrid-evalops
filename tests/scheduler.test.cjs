const {test}=require("node:test");
const assert=require("node:assert/strict");
const {parallelism,runCases,retryBusy,BusyApplication}=require("../workers/evaluation-worker/src/scheduler.ts");

test("concurrency is bounded and cancellation stops the next batch",async()=>{
  let active=0,peak=0;
  const saved=[];
  const complete=await runCases(["a","b","c","d"],async()=>saved.length===0,async(row,i)=>{
    peak=Math.max(++active,peak);
    await new Promise(resolve=>setTimeout(resolve,i?1:15));
    saved[i]=row;
    active--;
  },2);
  assert.equal(complete,false);
  assert.equal(peak,2);
  assert.deepEqual(saved,["a","b"]);
  assert.equal(parallelism("17"),3);
  assert.equal(parallelism("1"),1);
});
test("a failed batch drains before returning an error",async()=>{
  const saved=[];
  await assert.rejects(runCases([0,1,2],async()=>true,async n=>{
    if(!n)throw Error("bad case");
    await new Promise(resolve=>setTimeout(resolve,10));
    saved.push(n);
  },2),/bad case/);
  assert.deepEqual(saved,[1]);
});
test("transient failures back off, respect retry-after and stop after three attempts",async()=>{
  const delays=[];
  let attempts=0;
  const sleep=async ms=>delays.push(ms);
  await assert.rejects(retryBusy(async()=>{attempts++;throw new BusyApplication(503,0)},sleep),/503/);
  assert.equal(attempts,3);
  assert.deepEqual(delays,[250,500]);
  assert.equal(await retryBusy(async()=>{
    if(attempts++===3)throw new BusyApplication(429,1000);
    return "ok";
  },sleep),"ok");
  await assert.rejects(retryBusy(async()=>{throw Error("invalid")},sleep),/invalid/);
  await assert.rejects(retryBusy(async()=>{throw new BusyApplication(429,60000)},sleep),/429/);
  assert.deepEqual(delays,[250,500,1000]);
});
