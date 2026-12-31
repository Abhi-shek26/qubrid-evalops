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

export async function startRun(projectId:string, args:z.infer<typeof submission> & {
  name:string, useCache:boolean, target?:Target, ci?:z.infer<typeof metadata>
}) {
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
  const snapshot = JSON.stringify({suite,outputs,target,baseline,config:{systemPrompt,temperature,topP,
    maxTokens,inputCostPerMillion,cachedInputCostPerMillion,outputCostPerMillion}});
  const run = await prisma.experiment.create({data:{
    projectId,datasetId:dataset.id,name:args.name,model:target?"Application API":outputs?"Client application":project.model,
    snapshot,ciMetadata:args.ci?JSON.stringify(args.ci):null,
    useCache:!target && !outputs && !args.ci && args.useCache,
    failOnRegression:true,allowedQualityDrop:project.allowedQualityDrop
  }});
  try {
    await queue.add("run",{experimentId:run.id},{jobId:run.id,removeOnComplete:100,removeOnFail:100});
  } catch {
    await prisma.experiment.update({where:{id:run.id},data:{status:"FAILED",errorMessage:"Could not queue evaluation"}});
    throw new Error("Could not queue evaluation");
  }
  return {id:run.id,experimentId:run.id,status:run.status};
}
