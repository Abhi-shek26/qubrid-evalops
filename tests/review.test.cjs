// Run with node --require tsx/cjs --test tests/review.test.cjs after building workspace packages.
const test = require("node:test");
const assert = require("node:assert/strict");
const {matchOutputs,compatibleBaseline} = require("../apps/api/src/lib/validation.ts");
const {buildEvaluator} = require("@qubrid-evalops/eval-engine");
const cases = [{id:"a",input:"Return period?",expectedOutput:"30 days"},{id:"b",input:"Shipping?",expectedOutput:"Free"}];
const rows = cases.map(c=>({input:c.input,output:c.expectedOutput}));

test("match by exact input regardless of order",()=>{
  assert.deepEqual(matchOutputs(cases,[...rows].reverse()),["30 days","Free"]);
});
test("reject missing, extra, blank, mismatched and duplicate answers",()=>{
  for (const invalid of [[],[rows[0]],[...rows,rows[0]],[rows[0],rows[0]],
    [rows[0],{...rows[1],output:" "}],[rows[0],{...rows[1],input:"Other"}]]) {
    assert.throws(()=>matchOutputs(cases,invalid));
  }
});
test("only identical suites qualify, including zero quality",()=>{
  const suite = {testCases:cases,evaluators:["rule"],mode:"application"};
  const run = {id:"x",snapshot:JSON.stringify({suite}),qualityScore:0};
  assert.equal(compatibleBaseline(run,suite).qualityScore,0);
  for (const change of [{mode:"model"},{testCases:[]},{evaluators:[]}])
    assert.equal(compatibleBaseline(run,{...suite,...change}),null);
  assert.equal(compatibleBaseline(null,suite),null);
});
test("an empty rule cannot produce a perfect score",async()=>{
  await assert.rejects(async()=>buildEvaluator("RULE",{}).evaluate({input:"x",actualOutput:"x"}),/constraints/);
});

test("API queue and worker score actual application outputs against a frozen reference",async()=>{
  const fake = (name,exports)=>{
    const id=require.resolve(name);
    require.cache[id]={id,filename:id,loaded:true,exports};
  };
  let processor, stored, baseline;
  const results=[], jobs=[];
  const project={model:"unused",allowedQualityDrop:2,evaluators:[{type:"RULE",config:'{"exactMatch":true}'}]};
  const dataset={id:"dataset",project,testCases:cases};
  const db={
    dataset:{findFirst:async()=>dataset},
    experiment:{
      create:async({data})=>stored={...data,project,dataset,id:"run"+jobs.length,status:"QUEUED"},
      findUnique:async()=>stored,
      findFirst:async()=>baseline,
      updateMany:async({data,where})=>{if(stored.status!==where.status)return {count:0};Object.assign(stored,data);return {count:1}}
    },
    evaluationResult:{create:async({data})=>results.push(data)}
  };
  fake("../apps/api/src/lib/prisma.ts",{prisma:db});
  fake("../apps/api/src/lib/redis.ts",{redis:{}});
  fake("@qubrid-evalops/db",{PrismaClient:class { constructor(){return db} }});
  fake("bullmq",{
    Queue:class {async add(name,data){jobs.push({data})}},
    Worker:class {constructor(name,fn){processor=fn} on(){}}
  });
  fake("ioredis",class {});
  fake("@qubrid-evalops/qubrid-client", {QubridClient:class {chat(){throw Error("Unwanted model call")}}});
  const {startRun}=require("../apps/api/src/lib/runs.ts");
  require("../workers/evaluation-worker/src/index.ts");
  const args={name:"sample",datasetId:"dataset",outputs:rows,useCache:true};
  await assert.rejects(startRun("p",{...args,ci:{}}),/baseline/);
  await startRun("p",args);
  await processor(jobs.at(-1));
  await processor(jobs.at(-1));
  assert.equal(results.length,2,"duplicate delivery must not rerun cases");
  assert.equal(stored.qualityScore,100);
  assert.equal(stored.regressionDelta,null);
  baseline={...stored};
  dataset.baselineExperimentId=baseline.id;
  await startRun("p",{...args,ci:{},outputs:[{...rows[0],output:"60 days"},rows[1]]});
  project.evaluators=[];
  await processor(jobs.at(-1));
  assert.equal(stored.status,"FAILED");
  assert.equal(stored.useCache,false);
  assert.equal(stored.regressionDelta,-50);
  assert.equal(results[2].actualOutput,"60 days");
  await assert.rejects(startRun("p",args),/evaluators/);
  project.evaluators=[{type:"RAG_CITATION",config:"{}"}];
  await startRun("p",args);
  await assert.rejects(processor(jobs.at(-1)),/No applicable evaluator/);
  assert.equal(stored.status,"FAILED");
});
