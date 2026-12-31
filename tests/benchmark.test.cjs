const {test}=require("node:test");
const assert=require("node:assert/strict");
const {benchmarkSchema,performanceReport}=require("@qubrid-evalops/shared/dist/benchmark");
const variants=["fast","slow"].map(model=>({model,systemPrompt:"Use "+model,inputCostPerMillion:2,outputCostPerMillion:4}));
const batch={datasetId:"d",limits:{maxP95Ms:100,minQuality:90},variants};

test("reject duplicate pairs and missing prices for cost gates",()=>{
  assert.ok(benchmarkSchema.safeParse(batch).success);
  assert.ok(!benchmarkSchema.safeParse({...batch,variants:[variants[0],variants[0]]}).success);
  assert.ok(!benchmarkSchema.safeParse({...batch,limits:{maxCostUsd:1},variants:[variants[0],{...variants[1],inputCostPerMillion:0}]}).success);
});

test("nearest-rank P95 and inclusive boundaries",()=>{
  const metrics={qualityScore:90,passRate:80,totalCostUsd:0.1};
  const rows=Array.from({length:20},(_,i)=>({latencyMs:20-i}));
  const limits={minQuality:90,minPassRate:80,maxP95Ms:19,maxCostUsd:0.1};
  assert.deepEqual(performanceReport(limits,metrics,rows),{p95Ms:19,failures:[]});
  assert.equal(performanceReport({minQuality:91,minPassRate:81,maxP95Ms:18,maxCostUsd:0.09},metrics,rows).failures.length,4);
  assert.equal(performanceReport(limits,metrics,[{latencyMs:null}]).failures.length,1);
});

test("batch shares a suite and the worker isolates prompt, price and threshold outcomes",async()=>{
  const fake=(name,exports)=>{
    const id=require.resolve(name);
    require.cache[id]={id,filename:id,loaded:true,exports};
  };
  const project={model:"original",allowedQualityDrop:2,evaluators:[{type:"RULE",config:'{"exactMatch":true}'}]};
  const dataset={id:"d",project,testCases:[{id:"a",input:"Return period?",expectedOutput:"30 days"}]};
  let processJob,jobs;
  const runs=[];
  const db={
    $transaction:promises=>Promise.all(promises),
    dataset:{findFirst:async()=>dataset},
    experiment:{
      create:async({data})=>{const row={...data,status:"QUEUED",id:String(runs.length),project,dataset};runs.push(row);return row},
      findUnique:async({where})=>runs[where.id],
      updateMany:async({data,where})=>{Object.assign(runs[where.id],data);return {count:1}}
    },
    evaluationResult:{create:async()=>{}}
  };
  fake("../apps/api/src/lib/prisma.ts",{prisma:db});
  fake("../apps/api/src/lib/redis.ts",{redis:{}});
  fake("@qubrid-evalops/db",{PrismaClient:class {constructor(){return db}}});
  fake("bullmq",{Queue:class {async addBulk(data){jobs=data}},Worker:class {constructor(name,fn){processJob=fn}on(){}}});
  fake("ioredis",class {});
  fake("@qubrid-evalops/qubrid-client",{QubridClient:class {
    async chat({messages,model}){
      assert.equal(messages[0].content,"Use "+model);
      return {text:"30 days",model,latencyMs:model==="fast"?20:150,usage:{promptTokens:10,completionTokens:5,totalTokens:15}};
    }
  }});
  const {benchmark}=require("../apps/api/src/lib/runs.ts");
  require("../workers/evaluation-worker/src/index.ts");
  await benchmark("p",batch);
  project.systemPrompt="changed";
  for(const job of jobs) await processJob(job);
  assert.deepEqual(runs.map(r=>r.status),["COMPLETED","FAILED"]);
  const snapshots=runs.map(r=>JSON.parse(r.snapshot));
  assert.deepEqual(snapshots[0].suite,snapshots[1].suite);
  assert.equal(snapshots[0].batchId,snapshots[1].batchId);
  assert.equal(snapshots[1].report.p95Ms,150);
  assert.equal(snapshots[1].report.failures.length,1);
  assert.equal(runs[0].useCache,false);
  assert.equal(runs[0].totalCostUsd,0.00004);
  assert.equal(project.model,"original");
});
