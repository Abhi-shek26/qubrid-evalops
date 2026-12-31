import { benchmarkSchema, limitsSchema } from "@qubrid-evalops/shared/dist/benchmark";
import { randomUUID } from "node:crypto";
import { Target, verifyTarget } from "@qubrid-evalops/shared/dist/target";
import { z } from "zod";
import { Queue } from "bullmq";
import { prisma } from "./prisma";
import { redis } from "./redis";
import { createProjectSchema } from "@qubrid-evalops/shared";
import { matchOutputs, compatibleBaseline } from "./validation";

export const settings = createProjectSchema.pick({model:true, systemPrompt:true})
  .extend({model:z.string().trim().min(1).max(1000),systemPrompt:z.string().max(1000),allowedQualityDrop:z.number().min(0).max(100)}).strict();

export const submission = z.object({
  datasetId:z.string().min(1),
  outputs:z.array(z.object({
    input:z.string().min(1), output:z.string().min(1)
  }).strict()).min(1).max(5000).optional()
});
export const metadata = z.object({
  repository:z.string().regex(/^[\w.-]+\/[\w.-]+$/).optional(),
  attempt:z.string().regex(/^\d+$/).optional(),
  runId:z.string().regex(/^\d+$/).optional(),
  commitSha:z.string().regex(/^[a-f0-9]{40}$/i).optional(),
  pullRequestNumber:z.number().int().positive().optional()
});
const queue = new Queue("evaluation",{connection:redis});

type RunOptions = z.infer<typeof submission> & {
  name:string, useCache:boolean, target?:Target, ci?:z.infer<typeof metadata>
};
export async function startRun(projectId:string, args:RunOptions) {
  return (await enqueue(projectId,args))[0];
}
export async function benchmark(projectId:string, batch:z.infer<typeof benchmarkSchema>) {
  return enqueue(projectId,{datasetId:batch.datasetId,name:"Benchmark",useCache:false},batch);
}
async function enqueue(projectId:string, args:RunOptions, batch?:z.infer<typeof benchmarkSchema>) {
  const dataset = await prisma.dataset.findFirst({
    where:{id:args.datasetId, projectId},
    include:{
      testCases:{orderBy:{id:"asc"}},
      project:{include:{evaluators:{orderBy:{id:"asc"}}}}
    }
  });
  if (!dataset) throw new Error("Dataset not found");
  const {testCases, project} = dataset;
  const {evaluators,systemPrompt,temperature,topP,maxTokens,inputCostPerMillion,
    cachedInputCostPerMillion,outputCostPerMillion} = project;
  if (!testCases.length || !evaluators.length) throw new Error("Add test cases and evaluators before running.");
  if (evaluators.some(e=>["SEMANTIC","JSON_SCHEMA"].includes(e.type)))
    throw new Error("Unsupported evaluator selected.");
  const target = args.target && verifyTarget(projectId,args.target);
  if (target && args.outputs) throw new Error("Choose application API or uploaded answers.");
  const outputs = args.outputs ? matchOutputs(testCases,args.outputs) : undefined;
  const suite = {testCases,evaluators,mode:outputs || target?"application":"model"};
  const candidate = dataset.baselineExperimentId ? await prisma.experiment.findFirst({
    where:{projectId,datasetId:dataset.id,id:dataset.baselineExperimentId,status:"COMPLETED"}
  }) : null;
  const baseline = compatibleBaseline(candidate,suite);
  if (args.ci && !baseline) throw new Error("Set a completed baseline for this dataset, evaluator set and execution mode first.");
  const batchId=batch ? randomUUID() : undefined;
  const limits=batch?.limits ?? (args.ci ? limitsSchema.parse(JSON.parse(process.env.EVALOPS_CI_LIMITS || "{}")[projectId] ?? {}) : {});
  if (!batch && limits.maxCostUsd!=null && (outputs || !inputCostPerMillion || !outputCostPerMillion))
    throw new Error("Cost gates require priced model runs.");
  if(outputs && limits.maxP95Ms!=null) throw new Error("Uploaded answers have no measured latency.");
  const entries=(batch?.variants ?? [undefined]).map((variant,i)=>{
    const config={systemPrompt,temperature,topP,maxTokens,inputCostPerMillion,
      cachedInputCostPerMillion,outputCostPerMillion,...variant};
    if (variant) config.cachedInputCostPerMillion=variant.inputCostPerMillion;
    const snapshot=JSON.stringify({suite,outputs,target,baseline,config,batchId,limits});
    return prisma.experiment.create({data:{
      projectId,datasetId:dataset.id,name:batch?"Benchmark "+batchId?.slice(0,8)+" / "+(i+1):args.name,
      model:variant?.model ?? (target?"Application API":outputs?"Client application":project.model),
      snapshot,ciMetadata:args.ci?JSON.stringify(args.ci):null,
      useCache:!target && !outputs && !args.ci && args.useCache,
      failOnRegression:true,allowedQualityDrop:project.allowedQualityDrop
    }});
  });
  const runs=batch ? await prisma.$transaction(entries) : [await entries[0]];
  const jobs=runs.map(run=>({name:"run",data:{experimentId:run.id},
    opts:{jobId:run.id,removeOnComplete:100,removeOnFail:100}}));
  try {
    if (batch) await queue.addBulk(jobs);
    else await queue.add("run",jobs[0].data,jobs[0].opts);
  } catch {
    await prisma.experiment.updateMany({where:{id:{in:runs.map(r=>r.id)},status:"QUEUED"},
      data:{status:"FAILED",errorMessage:"Could not queue evaluation"}});
    throw new Error("Could not queue evaluation");
  }
  return runs.map(run=>({id:run.id,experimentId:run.id,status:run.status}));
}
