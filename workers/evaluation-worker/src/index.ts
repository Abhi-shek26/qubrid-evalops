import { runCases } from "./scheduler";
import { performanceReport } from "@qubrid-evalops/shared/dist/benchmark";
import { askApplication } from "./application";
import dotenv from "dotenv";
dotenv.config();

import { Worker, Job } from "bullmq";
import Redis from "ioredis";
import { PrismaClient } from "@qubrid-evalops/db";
import {
  buildEvaluator,
  aggregate
} from "@qubrid-evalops/eval-engine";
import { QubridClient } from "@qubrid-evalops/qubrid-client";
import { LLMCache } from "@qubrid-evalops/llm-cache";
import type { ChatMessage } from "@qubrid-evalops/shared";

const prisma = new PrismaClient();

const redis = new Redis(
  process.env.REDIS_URL ?? "redis://localhost:6379",
  {
    maxRetriesPerRequest: null
  }
);

const q = new QubridClient({
  apiKey: process.env.QUBRID_API_KEY!,
  baseURL:
    process.env.QUBRID_BASE_URL ??
    "https://platform.qubrid.com/v1"
});

const cache = new LLMCache(
  redis,
  Number(
    process.env.CACHE_TTL_SECONDS ?? 3600
  )
);

function parseJson(
  value: string | null | undefined
): Record<string, unknown> {
  if (!value) return {};

  try {
    return JSON.parse(value) as Record<
      string,
      unknown
    >;
  } catch {
    return {};
  }
}

function messages(
  input: string,
  systemPrompt?: string
): ChatMessage[] {
  return [
    ...(systemPrompt
      ? [
          {
            role: "system",
            content: systemPrompt
          } as ChatMessage
        ]
      : []),
    {
      role: "user",
      content: input
    }
  ];
}

async function infer(args: {
  projectId: string;
  model: string;
  input: string;
  systemPrompt?: string;
  temperature?: number;
  topP?: number;
  maxTokens?: number;
  useCache: boolean;
  inputCostPerMillion: number;
  cachedInputCostPerMillion: number;
  outputCostPerMillion: number;
}) {
  const msgs = messages(
    args.input,
    args.systemPrompt
  );

  const keyInput = {
    projectId: args.projectId,
    namespace: "evaluation",
    model: args.model,
    messages: msgs,
    temperature: args.temperature,
    topP: args.topP,
    maxTokens: args.maxTokens
  };

  /*
   * =====================================================
   * CACHE CHECK
   * =====================================================
   */

  if (args.useCache) {
    const lookupStart = performance.now();
    const hit =
      await cache.get(keyInput);

    if (hit) {
      console.log(
        `[CACHE HIT] "${args.input.substring(
          0,
          60
        )}..."`
      );

      return {
        text: hit.text,
        model: hit.model,

        promptTokens:
          hit.promptTokens,

        completionTokens:
          hit.completionTokens,

        totalTokens:
          hit.totalTokens,

        cachedInputTokens:
          hit.cachedInputTokens ?? 0,

        latencyMs: Math.round(performance.now() - lookupStart),

        originalLatencyMs:
          hit.originalLatencyMs,

        /*
         * We did not call Qubrid.
         * Therefore the current evaluation
         * incurs zero additional LLM cost.
         */
        costUsd: 0,

        /*
         * This is what the request would have
         * cost without our cache.
         */
        uncachedCostUsd:
          hit.estimatedCostUsd,

        cacheHit: true
      };
    }

    console.log(
      `[CACHE MISS] "${args.input.substring(
        0,
        60
      )}..."`
    );
  }

  /*
   * =====================================================
   * QUBRID API CALL
   * =====================================================
   */

  console.log(
    `[QUBRID CALL] model=${args.model}`
  );

  const response = await q.chat({
    model: args.model,
    messages: msgs,
    temperature: args.temperature,
    topP: args.topP,
    maxTokens: args.maxTokens
  });

  console.log(
    `[QUBRID RESPONSE] latency=${response.latencyMs}ms tokens=${response.usage.totalTokens}`
  );

  /*
   * =====================================================
   * COST CALCULATION
   * =====================================================
   */

  const inputRate =
    args.inputCostPerMillion;

  const outputRate =
    args.outputCostPerMillion;

  const cachedInput =
    response.usage.cachedInputTokens ?? 0;

  const uncachedInput = Math.max(
    0,
    response.usage.promptTokens -
      cachedInput
  );

  const costUsd =
    (uncachedInput / 1_000_000) *
      inputRate +
    (cachedInput / 1_000_000) *
      args.cachedInputCostPerMillion +
    (response.usage.completionTokens /
      1_000_000) *
      outputRate;

  const uncachedCostUsd =
    (response.usage.promptTokens /
      1_000_000) *
      inputRate +
    (response.usage.completionTokens /
      1_000_000) *
      outputRate;

  /*
   * =====================================================
   * STORE RESPONSE IN CACHE
   * =====================================================
   */

  if (args.useCache) {
    await cache.set(keyInput, {
      text: response.text,
      model: response.model,

      promptTokens:
        response.usage.promptTokens,

      completionTokens:
        response.usage.completionTokens,

      totalTokens:
        response.usage.totalTokens,

      cachedInputTokens:
        response.usage.cachedInputTokens,

      originalLatencyMs:
        response.latencyMs,

      estimatedCostUsd: costUsd,

      createdAt:
        new Date().toISOString()
    });

    console.log(
      `[CACHE STORE] "${args.input.substring(
        0,
        60
      )}..."`
    );
  }

  return {
    text: response.text,
    model: response.model,

    promptTokens:
      response.usage.promptTokens,

    completionTokens:
      response.usage.completionTokens,

    totalTokens:
      response.usage.totalTokens,

    cachedInputTokens:
      response.usage.cachedInputTokens ??
      0,

    latencyMs:
      response.latencyMs,

    originalLatencyMs:
      response.latencyMs,

    costUsd,

    uncachedCostUsd,

    cacheHit: false
  };
}

/*
 * =========================================================
 * RUN EVALUATION
 * =========================================================
 */

async function run(job: Job) {
  const { experimentId } =
    job.data as {
      experimentId: string;
    };

  console.log(
    `\n[EVALUATION START] ${experimentId}`
  );

  const stored =
    await prisma.experiment.findUnique({
      where: {
        id: experimentId
      },

      include: {
        project: {
          include: {
            evaluators: true
          }
        },

        dataset: {
          include: {
            testCases: true
          }
        }
      }
    });

  if (!stored) {
    throw new Error(
      "Experiment not found"
    );
  }

  // Legacy queued runs can still finish, but cannot become baselines.
  const snapshot = stored.snapshot ? JSON.parse(stored.snapshot) : null;
  const experiment: typeof stored = snapshot ? {
    ...stored,
    project: {...stored.project, ...snapshot.config, evaluators:snapshot.suite.evaluators},
    dataset: {...stored.dataset, testCases:snapshot.suite.testCases}
  } : stored;

  console.log(
    `[EVALUATION] Dataset contains ${experiment.dataset.testCases.length} test cases`
  );

  console.log(
    `[EVALUATION] Cache enabled: ${experiment.useCache}`
  );

  // Only one delivery may claim an experiment, including after a worker restart.
  const claim = await prisma.experiment.updateMany({
    where:{id:experiment.id,status:"QUEUED"},data:{status:"RUNNING"}
  });
  if (!claim.count) return;

  /*
   * Load evaluators
   */

  const evaluatorDefs =
    experiment.project.evaluators.map(
      (e) => ({
        type: e.type as any,
        config: parseJson(e.config)
      })
    );

  console.log(
    `[EVALUATION] Evaluators: ${evaluatorDefs.length}`
  );

  const results: Array<any> = [];

  try {
    /*
     * =====================================================
     * RUN EVERY TEST CASE
     * =====================================================
     */

    if (!evaluatorDefs.length || !experiment.dataset.testCases.length)
      throw new Error("No test cases or evaluators configured.");
    const finished=await runCases(experiment.dataset.testCases,async()=>{
      const state=await prisma.experiment.findUnique({where:{id:experiment.id},select:{status:true}});
      return state?.status==="RUNNING";
    },async(testCase,index)=>{
      console.log(
        `\n[TEST CASE] ${testCase.id}`
      );

      /*
       * -----------------------------------------------------
       * INFERENCE
       * -----------------------------------------------------
       */

      const direct = snapshot?.target
        ? await askApplication(experiment.projectId,snapshot.target,testCase.input,experiment.id+"-"+testCase.id)
        : snapshot?.outputs ? {text:String(snapshot.outputs[index]),latencyMs:null} : null;
      const response = direct ? {
        ...direct,
        promptTokens:null, completionTokens:null, totalTokens:null,
        costUsd:null, uncachedCostUsd:null, cacheHit:false, cachedInputTokens:0
      } : await infer({
        projectId:
          experiment.projectId,

        model:
          experiment.model,

        input:
          testCase.input,

        systemPrompt:
          experiment.project.systemPrompt ??
          undefined,

        temperature:
          experiment.project.temperature ??
          undefined,

        topP:
          experiment.project.topP ??
          undefined,

        maxTokens:
          experiment.project.maxTokens ??
          undefined,

        useCache:
          experiment.useCache,

        inputCostPerMillion:
          experiment.project
            .inputCostPerMillion,

        cachedInputCostPerMillion:
          experiment.project
            .cachedInputCostPerMillion,

        outputCostPerMillion:
          experiment.project
            .outputCostPerMillion
      });

      /*
       * -----------------------------------------------------
       * EVALUATION
       * -----------------------------------------------------
       */

      let score = 1;

      let passed = true;

      let reason =
        "No evaluators configured.";

      const checks: Array<{
        type: string;
        score: number;
        passed: boolean;
        reason: string;
      }> = [];

      const evaluatorUsage = {
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
        latencyMs: 0,
        estimatedCostUsd: 0,
        uncachedEstimatedCostUsd: 0,
        cachedInputTokens: 0
      };

      if (evaluatorDefs.length) {
        for (const def of evaluatorDefs) {
          const evaluator = buildEvaluator(
            def.type,
            def.config,
            {
              qubridClient: q,
              inputCostPerMillion:
                experiment.project.inputCostPerMillion,
              cachedInputCostPerMillion:
                experiment.project.cachedInputCostPerMillion,
              outputCostPerMillion:
                experiment.project.outputCostPerMillion
            }
          );

          const result =
            await evaluator.evaluate({
              input: testCase.input,

              expectedOutput:
                testCase.expectedOutput ??
                undefined,

              actualOutput:
                response.text,

              metadata:
                parseJson(
                  testCase.metadata
                )
            });

          if (result.usage) {
            evaluatorUsage.inputTokens +=
              result.usage.inputTokens;

            evaluatorUsage.outputTokens +=
              result.usage.outputTokens;

            evaluatorUsage.totalTokens +=
              result.usage.totalTokens;

            evaluatorUsage.latencyMs +=
              result.usage.latencyMs;

            evaluatorUsage.estimatedCostUsd +=
              result.usage.estimatedCostUsd;

            evaluatorUsage.uncachedEstimatedCostUsd +=
              result.usage.uncachedEstimatedCostUsd;

            evaluatorUsage.cachedInputTokens +=
              result.usage.cachedInputTokens;
          }

          const isApplicable =
            !("applicable" in result) ||
            result.applicable !== false;

          if (isApplicable) {
            checks.push({
              type: def.type,
              score: result.score,
              passed: result.passed,
              reason: result.reason
            });
          } else {
            console.log(
              `[EVALUATOR SKIPPED] ${def.type}: ${result.reason}`
            );
          }
        }

        /*
         * Multiple evaluators:
         *
         * Final score = average score
         * Final pass = every evaluator passes
         */
        if (!checks.length) throw new Error("No applicable evaluator for case " + testCase.id);
        score =
          checks.reduce(
            (sum, x) =>
              sum + x.score,
            0
          ) / checks.length;

        passed =
          checks.every(
            (x) => x.passed
          );

        reason =
          checks
            .map(
              (x) => x.reason
            )
            .join(" | ");
      }

      console.log(
        `[RESULT] score=${score} passed=${passed} cacheHit=${response.cacheHit}`
      );

      /*
       * -----------------------------------------------------
       * SAVE RESULT
       * -----------------------------------------------------
       */

      const row = {
        testCaseId: testCase.id,

        actualOutput: response.text,

        score,

        passed,

        reason,

        evaluatorResults:
          JSON.stringify(checks),

        latencyMs: response.latencyMs,

        inputTokens: response.promptTokens,

        outputTokens: response.completionTokens,

        totalTokens: response.totalTokens,

        estimatedCostUsd: response.costUsd,

        uncachedEstimatedCostUsd:
          response.uncachedCostUsd,

        cacheHit: response.cacheHit,

        cachedInputTokens:
          response.cachedInputTokens
      };

      const aggregateRow = {
        ...row,
        evaluatorUsage
      };

      results[index]=aggregateRow;

      await prisma.evaluationResult.create(
        {
          data: {
            experimentId:
              experiment.id,

            ...row
          }
        }
      );
    });
    if (!finished) return;

    /*
     * =====================================================
     * AGGREGATE METRICS
     * =====================================================
     */

    const m =
      aggregate(results);

    console.log(
      `\n[EVALUATION COMPLETE]`
    );

    console.log(
      `Quality: ${m.qualityScore.toFixed(
        2
      )}%`
    );

    console.log(
      `Pass rate: ${m.passRate.toFixed(
        2
      )}%`
    );

    console.log(
      `Cache hit rate: ${m.cacheHitRate.toFixed(
        2
      )}%`
    );

    console.log(
      `Cache miss rate: ${m.cacheMissRate.toFixed(
        2
      )}%`
    );

    console.log(
      `LLM calls avoided: ${m.llmCallsAvoided}`
    );

    console.log(
      `Estimated savings: $${m.estimatedCostSavedUsd.toFixed(
        6
      )}`
    );

    /*
     * =====================================================
     * REGRESSION CHECK
     * =====================================================
     */

    const report=performanceReport(snapshot?.limits ?? {},m,results);
    const baseline = snapshot?.baseline;
    const regressionDelta = baseline ? Number((m.qualityScore - baseline.qualityScore).toFixed(8)) : null;
    const regressionPassed = regressionDelta === null || regressionDelta >= -experiment.allowedQualityDrop;

    /*
     * =====================================================
     * FINAL EXPERIMENT UPDATE
     * =====================================================
     */

    await prisma.experiment.updateMany({
      where: {
        status:"RUNNING",id: experiment.id
      },

      data: {
        snapshot: snapshot ? JSON.stringify({...snapshot,report}) : undefined,
        status:
          report.failures.length || (experiment.failOnRegression && !regressionPassed)
            ? "FAILED"
            : "COMPLETED",

        qualityScore:
          m.qualityScore,

        passRate:
          m.passRate,

        avgLatencyMs:
          m.avgLatencyMs,

        totalTokens:
          m.totalTokens,

        totalCostUsd:
          m.totalCostUsd,

        cacheHitRate:
          m.cacheHitRate,

        cacheMissRate:
          m.cacheMissRate,

        cachedInputTokens:
          m.cachedInputTokens,

        llmCallsAvoided:
          m.llmCallsAvoided,

        estimatedCostSavedUsd:
          m.estimatedCostSavedUsd,

        regressionDelta,

        regressionPassed
      }
    });

    console.log(
      `[EXPERIMENT FINISHED] ${experiment.id}`
    );
  } catch (error) {
    console.error(
      `[EVALUATION FAILED]`,
      error
    );

    await prisma.experiment.updateMany({
      where: {
        status:"RUNNING",id: experiment.id
      },

      data: {
        status: "FAILED",

        errorMessage:
          error instanceof Error
            ? error.message.slice(0, 950)
            : "Unknown error"
      }
    });

    throw error;
  }
}

/*
 * =========================================================
 * BULLMQ WORKER
 * =========================================================
 */

const worker = new Worker(
  "evaluation",
  run,
  {
    connection: redis,
    maxStalledCount: 0,
    concurrency: 3
  }
);

worker.on(
  "completed",
  (job) => {
    console.log(
      `[QUEUE COMPLETED] job=${job.id}`
    );
  }
);

worker.on(
  "failed",
  async (job, error) => {
    const id=job?.data.experimentId;
    if(id){
      try {
        await prisma.experiment.updateMany({
          where:{id,status:{in:["QUEUED","RUNNING"]}},
          data:{status:"FAILED",errorMessage:"Worker could not finish the evaluation."}
        });
        const row=await prisma.experiment.findUnique({where:{id},select:{status:true}});
        if(row?.status==="FAILED")
          await redis.xadd("evalops:dead-letters","MAXLEN","~",1000,"*","experimentId",id,"jobId",String(job?.id));
      } catch { console.error("Failed to record dead letter",id); }
    }
    console.error(
      `[QUEUE FAILED] job=${job?.id}`,
      error
    );
  }
);

worker.on(
  "error",
  (error) => {
    console.error(
      `[WORKER ERROR]`,
      error
    );
  }
);

console.log(
  "Evaluation worker is running"
);