import { benchmarkSchema } from "@qubrid-evalops/shared/dist/benchmark";
import { benchmark } from "../lib/runs";
import { createHash } from "node:crypto";
import { allowedTargets, targetSchema } from "@qubrid-evalops/shared/dist/target";
import { Router } from "express";
import crypto from "crypto";
import { prisma } from "../lib/prisma";
import { auth, AuthRequest } from "../middleware/auth";
import {
  projectAuth,
  ProjectAuthRequest,
} from "../middleware/projectAuth";
import {
  createProjectSchema,
  createDatasetSchema,
  createTestCaseSchema,
  createEvaluatorSchema,
  runEvaluationSchema
} from "@qubrid-evalops/shared";
import { settings, startRun, submission } from "../lib/runs";

const router = Router();

/*
 * This route supports BOTH:
 *
 * 1. Normal JWT authentication
 * 2. Project CI-token authentication
 *
 * IMPORTANT:
 * It must be placed BEFORE router.use(auth),
 * otherwise CI tokens would be rejected by the
 * normal JWT middleware first.
 */
router.get(
  "/:id/experiments/:experimentId",
  projectAuth,
  async (req: ProjectAuthRequest, res) => {
    const projectId = String(req.params.id);
    const experimentId = String(req.params.experimentId);

    /*
     * CI token authentication.
     *
     * Make sure the CI token belongs to the
     * project being requested.
     */
    if (
      req.ciProjectId &&
      req.ciProjectId !== projectId
    ) {
      return res.status(403).json({
        success: false,
        message: "CI token does not belong to this project",
      });
    }

    /*
     * JWT authentication.
     *
     * If the request came from the dashboard,
     * make sure the logged-in user owns the project.
     *
     * For CI-token requests, req.userId is undefined,
     * so no userId filter is applied here.
     */
    const project = await prisma.project.findFirst({
      where: {
        id: projectId,
        ...(req.userId
          ? {
              userId: req.userId,
            }
          : {}),
      },
    });

    if (!project) {
      return res.status(404).json({
        success: false,
        message: "Project not found",
      });
    }

    const experiment =
      await prisma.experiment.findFirst({
        where: {
          id: experimentId,
          projectId: project.id,
        },
        include: {
          results: {
            take: req.ciProjectId ? 0 : undefined,
            orderBy: {
              createdAt: "asc",
            },
            include: {
              testCase: true,
            },
          },
        },
      });

    if (!experiment) {
      return res.status(404).json({
        success: false,
        message: "Experiment not found",
      });
    }

    const snapshot = experiment.snapshot ? JSON.parse(experiment.snapshot) : null;
    const baseline = !req.ciProjectId && snapshot?.baseline && experiment.regressionDelta != null
      ? await prisma.evaluationResult.findMany({
          where:{experimentId:snapshot.baseline.id,experiment:{projectId}},
          select:{testCaseId:true,actualOutput:true}
        }) : [];
    const previous = new Map(baseline.map(r=>[r.testCaseId,r.actualOutput]));

    return res.json({
      success: true,
      data: req.ciProjectId ? {
        id:experiment.id,status:experiment.status,qualityScore:experiment.qualityScore,
        regressionDelta:experiment.regressionDelta,gateFailures:snapshot?.report?.failures,errorMessage:experiment.errorMessage ? "Execution failed" : null
      } : { ...experiment, snapshot: undefined, target:snapshot?.target,
        report:snapshot?.report,limits:snapshot?.limits,
        suiteId:snapshot ? createHash("sha256").update(JSON.stringify(snapshot.suite)).digest("hex") : null,
        promptVersion:snapshot?.suite.mode==="model" ? createHash("sha256").update(snapshot.config.systemPrompt ?? "").digest("hex").slice(0,10) : null,
        prompt:snapshot?.suite.mode==="model" ? snapshot.config.systemPrompt ?? "" : null,
        priced:!!(snapshot?.config.inputCostPerMillion && snapshot?.config.outputCostPerMillion && snapshot.suite.mode==="model"),
        results:experiment.results?.map(row=>({...row,baselineOutput:previous.get(row.testCaseId)})),
        regressionPassed:experiment.regressionDelta == null ? null : experiment.regressionPassed },
    });
  }
);

/*
 * Everything else in this router requires normal JWT auth.
 */
router.use(auth);

router.post("/:id/experiments/:experimentId/cancel",async(req:AuthRequest,res)=>{
  const result=await prisma.experiment.updateMany({
    where:{id:String(req.params.experimentId),projectId:String(req.params.id),
      project:{userId:req.userId!},status:{in:["RUNNING","QUEUED"]}},
    data:{status:"CANCELLED"}
  });
  if(!result.count) return res.status(409).json({message:"Run is unavailable or already finished."});
  res.json({success:true,data:{status:"CANCELLED"}});
});

router.get("/:id/experiments/:experimentId/progress",async(req:AuthRequest,res)=>{
  const where={id:String(req.params.experimentId),projectId:String(req.params.id),project:{userId:req.userId!}};
  const initial=await prisma.experiment.findFirst({where,select:{snapshot:true}});
  if(!initial)return res.sendStatus(404);
  const total=initial.snapshot ? JSON.parse(initial.snapshot).suite.testCases.length : null;
  res.set({"Content-Type":"text/event-stream","Cache-Control":"no-cache, no-transform","X-Accel-Buffering":"no"});
  res.flushHeaders();
  const until=Date.now()+120000;
  try{
    while(!res.destroyed && Date.now()<until){
      const row=await prisma.experiment.findFirst({where,select:{status:true,_count:{select:{results:true}}}});
      if(!row || res.destroyed) break;
      const event={status:row.status,finished:row._count.results,total};
      if(!res.write("data: "+JSON.stringify(event)+"\n\n")) break;
      if(!["QUEUED","RUNNING"].includes(row.status))break;
      await new Promise(resolve=>setTimeout(resolve,750));
    }
  }finally{res.end();}
});


router.get("/", async (req: AuthRequest, res) => {
  const projects = await prisma.project.findMany({
    where: { userId: req.userId! },
    include:{
      _count:{select:{datasets:true,evaluators:true,experiments:true}},
      experiments:{take:10,orderBy:{createdAt:"desc"},select:{
        id:true,status:true,name:true,createdAt:true,qualityScore:true,regressionDelta:true
      }}
    },
    orderBy: { createdAt: "desc" }
  });

  res.json({ success: true, data: projects });
});

router.post("/", async (req: AuthRequest, res) => {
  const parsed = createProjectSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      errors: parsed.error.flatten()
    });
  }

  const project = await prisma.project.create({
    data: {
      ...parsed.data,
      userId: req.userId!
    }
  });

  res.status(201).json({
    success: true,
    data: project
  });
});

router.get("/:id", async (req: AuthRequest, res) => {
  const projectId = String(req.params.id);

  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      userId: req.userId!
    },
    include: {
      datasets: true,
      evaluators: true,
      experiments: {
        omit: { snapshot: true },
        orderBy: { createdAt: "desc" },
        take: 20
      },

    }
  });

  if (!project) {
    return res.status(404).json({
      success: false,
      message: "Project not found"
    });
  }

  res.json({
    success: true,
    data: {...project,targets:allowedTargets(project.id)}
  });
});

router.post("/:id/datasets", async (req: AuthRequest, res) => {
  const projectId = String(req.params.id);

  const parsed = createDatasetSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      errors: parsed.error.flatten()
    });
  }

  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      userId: req.userId!
    }
  });

  if (!project) {
    return res.status(404).json({
      success: false,
      message: "Project not found"
    });
  }

  const dataset = await prisma.dataset.create({
    data: {
      ...parsed.data,
      projectId: project.id
    }
  });

  res.status(201).json({
    success: true,
    data: dataset
  });
});


/*
 * =========================================================
 * DATASET VERSIONING
 * =========================================================
 *
 * Creates an immutable snapshot of an existing dataset.
 * The test cases are copied into a new Dataset row with
 * an incremented version number.
 */
router.post(
  "/:id/datasets/:datasetId/version",
  async (req: AuthRequest, res) => {
    try {
      const projectId = String(req.params.id);
      const datasetId = String(req.params.datasetId);

      /*
       * Verify that the logged-in user owns the project.
       */
      const project = await prisma.project.findFirst({
        where: {
          id: projectId,
          userId: req.userId!
        }
      });

      if (!project) {
        return res.status(404).json({
          success: false,
          message: "Project not found"
        });
      }

      /*
       * Load the source dataset and all test cases.
       */
      const sourceDataset =
        await prisma.dataset.findFirst({
          where: {
            id: datasetId,
            projectId: project.id
          },
          include: {
            testCases: true
          }
        });

      if (!sourceDataset) {
        return res.status(404).json({
          success: false,
          message: "Dataset not found"
        });
      }

      /*
       * Find the highest existing version for the
       * same dataset name in this project.
       */
      const latestDataset =
        await prisma.dataset.findFirst({
          where: {
            projectId: project.id,
            name: sourceDataset.name
          },
          orderBy: {
            version: "desc"
          }
        });

      const nextVersion =
        (latestDataset?.version ??
          sourceDataset.version) + 1;

      /*
       * Create a new immutable dataset snapshot.
       */
      const newDataset =
        await prisma.dataset.create({
          data: {
            projectId: project.id,
            name: sourceDataset.name,
            description:
              sourceDataset.description,
            version: nextVersion,

            testCases: {
              create:
                sourceDataset.testCases.map(
                  (testCase) => ({
                    input: testCase.input,
                    expectedOutput:
                      testCase.expectedOutput,
                    metadata:
                      testCase.metadata
                  })
                )
            }
          },
          include: {
            testCases: true
          }
        });

      return res.status(201).json({
        success: true,
        data: newDataset,
        message:
          `Dataset version ${nextVersion} created successfully`
      });
    } catch (error) {
      console.error(JSON.stringify({event:"Dataset version creation error:"}));

      return res.status(500).json({
        success: false,
        message:
          "Failed to create dataset version"
      });
    }
  }
);

router.get("/:id/evaluators", async (req: AuthRequest, res) => {
  const projectId = String(req.params.id);

  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      userId: req.userId!
    }
  });

  if (!project) {
    return res.status(404).json({
      success: false,
      message: "Project not found"
    });
  }

  const evaluators = await prisma.evaluator.findMany({
    where: {
      projectId: project.id
    },
    orderBy: {
      createdAt: "desc"
    }
  });

  res.json({
    success: true,
    data: evaluators
  });
});

router.post("/:id/evaluators", async (req: AuthRequest, res) => {
  const projectId = String(req.params.id);

  const parsed = createEvaluatorSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      errors: parsed.error.flatten()
    });
  }

  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      userId: req.userId!
    }
  });

  if (!project) {
    return res.status(404).json({
      success: false,
      message: "Project not found"
    });
  }

  const evaluator = await prisma.evaluator.create({
    data: {
      projectId: project.id,
      name: parsed.data.name,
      type: parsed.data.type,
      config: JSON.stringify(parsed.data.config)
    }
  });

  res.status(201).json({
    success: true,
    data: evaluator
  });
});

router.patch("/:id/settings", async (req:AuthRequest,res)=>{
  const parsed = settings.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({message:"Check model, prompt and allowed drop (0-100)."});
  const result = await prisma.project.updateMany({
    where:{id:String(req.params.id),userId:req.userId!},data:parsed.data
  });
  if (!result.count) return res.status(404).json({message:"Project not found"});
  res.json({success:true,data:parsed.data});
});

router.post("/:id/benchmarks",async(req:AuthRequest,res)=>{
  const parsed=benchmarkSchema.safeParse(req.body);
  if(!parsed.success) return res.status(400).json({message:parsed.error.issues[0].message});
  const id=String(req.params.id);
  const owner=await prisma.project.findFirst({where:{id,userId:req.userId!},select:{id:true}});
  if(!owner) return res.status(404).json({message:"Project not found"});
  try {
    res.status(202).json({success:true,data:await benchmark(id,parsed.data)});
  } catch(error) {
    res.status(400).json({message:error instanceof Error && error.name==="Error" && !("code" in error) ? error.message : "Cannot start benchmark"});
  }
});

router.post("/:id/evaluations", async (req:AuthRequest,res)=>{
  const projectId = String(req.params.id);
  const parsed = runEvaluationSchema.merge(submission).extend({target:targetSchema.optional()}).safeParse(req.body);
  if (!parsed.success) return res.status(400).json({message:"Invalid evaluation inputs"});
  const project = await prisma.project.findFirst({where:{id:projectId,userId:req.userId!}});
  if (!project) return res.status(404).json({message:"Project not found"});
  try {
    const data = await startRun(projectId,{...parsed.data,
      name:parsed.data.name ?? ("Evaluation "+new Date().toISOString())});
    res.status(202).json({success:true,data});
  } catch (error) {
    res.status(400).json({message:error instanceof Error && error.name==="Error" && !("code" in error) ? error.message : "Cannot start evaluation"});
  }
});

router.get("/:id/experiments", async (req: AuthRequest, res) => {
  const projectId = String(req.params.id);

  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      userId: req.userId!
    }
  });

  if (!project) {
    return res.status(404).json({
      success: false,
      message: "Project not found"
    });
  }

  const experiments = await prisma.experiment.findMany({
    omit: { snapshot: true },
    where: {
      projectId: project.id
    },
    orderBy: {
      createdAt: "desc"
    }
  });

  res.json({
    success: true,
    data: experiments.map(e=>({...e,regressionPassed:e.regressionDelta==null?null:e.regressionPassed}))
  });
});

router.get(
  "/:id/analytics",
  async (req: AuthRequest, res) => {
    try {
      const projectId = String(req.params.id);

      /*
       * Make sure the logged-in user owns the project.
       */
      const project = await prisma.project.findFirst({
        where: {
          id: projectId,
          userId: req.userId!
        },
        include: {
          datasets: {select:{baselineExperimentId:true}}
        }
      });

      if (!project) {
        return res.status(404).json({
          success: false,
          message: "Project not found"
        });
      }

      /*
       * Fetch experiments in chronological order.
       */
      const experiments =
        await prisma.experiment.findMany({
          omit: { snapshot: true },
          where: {
            projectId: project.id
          },
          orderBy: {
            createdAt: "asc"
          },
          include: {
            results: {
              select: {
                evaluatorResults: true
              }
            }
          }
        });

      /*
       * ---------------------------------------------------------
       * OVERALL RUN TRENDS
       * ---------------------------------------------------------
       */
      const trends = experiments.map(
        (experiment) => ({
          experimentId: experiment.id,
          name: experiment.name,
          model: experiment.model,
          status: experiment.status,
          createdAt: experiment.createdAt,

          qualityScore:
            experiment.qualityScore,

          passRate:
            experiment.passRate,

          avgLatencyMs:
            experiment.avgLatencyMs,

          totalTokens:
            experiment.totalTokens,

          totalCostUsd:
            experiment.totalCostUsd,

          cacheHitRate:
            experiment.cacheHitRate,

          cacheMissRate:
            experiment.cacheMissRate,

          cachedInputTokens:
            experiment.cachedInputTokens,

          estimatedCostSavedUsd:
            experiment.estimatedCostSavedUsd,

          regressionDelta:
            experiment.regressionDelta,

          regressionPassed:
            experiment.regressionPassed
        })
      );

      /*
       * ---------------------------------------------------------
       * REGRESSION HISTORY
       * ---------------------------------------------------------
       */
      const regressionHistory =
        experiments
          .filter(
            (experiment) =>
              experiment.regressionDelta !== null &&
              experiment.regressionDelta !== undefined
          )
          .map((experiment) => ({
            experimentId: experiment.id,
            name: experiment.name,
            model: experiment.model,
            createdAt: experiment.createdAt,
            qualityScore:
              experiment.qualityScore,
            regressionDelta:
              experiment.regressionDelta,
            regressionPassed:
              experiment.regressionPassed,
            allowedQualityDrop:
              experiment.allowedQualityDrop,
            status: experiment.status
          }));

      /*
       * ---------------------------------------------------------
       * EVALUATOR-WISE TRENDS
       * ---------------------------------------------------------
       *
       * evaluatorResults is stored as:
       *
       * [
       *   {
       *     type,
       *     score,
       *     passed,
       *     reason
       *   }
       * ]
       */
      const evaluatorBuckets =
        new Map<
          string,
          {
            scores: number[];
            passed: number;
            total: number;
            points: Array<{
              experimentId: string;
              experimentName: string;
              createdAt: Date;
              score: number;
              passed: boolean;
            }>;
          }
        >();

      for (const experiment of experiments) {
        for (const result of experiment.results) {
          if (!result.evaluatorResults) {
            continue;
          }

          let checks: Array<{
            type?: string;
            score?: number;
            passed?: boolean;
            reason?: string;
          }> = [];

          try {
            const parsed =
              JSON.parse(
                result.evaluatorResults
              );

            if (Array.isArray(parsed)) {
              checks = parsed;
            }
          } catch {
            /*
             * Ignore malformed historical
             * evaluator-result JSON.
             */
            continue;
          }

          for (const check of checks) {
            if (
              !check.type ||
              typeof check.score !== "number"
            ) {
              continue;
            }

            const evaluatorType =
              check.type;

            if (
              !evaluatorBuckets.has(
                evaluatorType
              )
            ) {
              evaluatorBuckets.set(
                evaluatorType,
                {
                  scores: [],
                  passed: 0,
                  total: 0,
                  points: []
                }
              );
            }

            const bucket =
              evaluatorBuckets.get(
                evaluatorType
              )!;

            const score = Math.max(
              0,
              Math.min(1, check.score)
            );

            bucket.scores.push(score);
            bucket.total += 1;

            if (check.passed) {
              bucket.passed += 1;
            }

            bucket.points.push({
              experimentId:
                experiment.id,
              experimentName:
                experiment.name,
              createdAt:
                experiment.createdAt,
              score: score * 100,
              passed:
                Boolean(check.passed)
            });
          }
        }
      }

      const evaluatorTrends =
        Array.from(
          evaluatorBuckets.entries()
        ).map(
          ([type, bucket]) => {
            const averageScore =
              bucket.scores.length
                ? bucket.scores.reduce(
                    (sum, score) =>
                      sum + score,
                    0
                  ) /
                  bucket.scores.length
                : 0;

            const passRate =
              bucket.total
                ? (bucket.passed /
                    bucket.total) *
                  100
                : 0;

            return {
              type,
              averageScore:
                averageScore * 100,
              passRate,
              totalEvaluations:
                bucket.total,
              points: bucket.points
            };
          }
        );

      /*
       * ---------------------------------------------------------
       * MODEL COMPARISON
       * ---------------------------------------------------------
       */
      const modelBuckets =
        new Map<
          string,
          {
            runs: number;
            quality: number[];
            passRate: number[];
            latency: number[];
            cost: number[];
            tokens: number[];
          }
        >();

      for (const experiment of experiments) {
        const model =
          experiment.model;

        if (
          !modelBuckets.has(model)
        ) {
          modelBuckets.set(model, {
            runs: 0,
            quality: [],
            passRate: [],
            latency: [],
            cost: [],
            tokens: []
          });
        }

        const bucket =
          modelBuckets.get(model)!;

        bucket.runs += 1;

        if (
          experiment.qualityScore !== null &&
          experiment.qualityScore !== undefined
        ) {
          bucket.quality.push(
            experiment.qualityScore
          );
        }

        if (
          experiment.passRate !== null &&
          experiment.passRate !== undefined
        ) {
          bucket.passRate.push(
            experiment.passRate
          );
        }

        if (
          experiment.avgLatencyMs !== null &&
          experiment.avgLatencyMs !== undefined
        ) {
          bucket.latency.push(
            experiment.avgLatencyMs
          );
        }

        bucket.cost.push(
          experiment.totalCostUsd
        );

        bucket.tokens.push(
          experiment.totalTokens
        );
      }

      const average = (
        values: number[]
      ): number =>
        values.length
          ? values.reduce(
              (sum, value) =>
                sum + value,
              0
            ) / values.length
          : 0;

      const modelComparison =
        Array.from(
          modelBuckets.entries()
        ).map(
          ([model, bucket]) => ({
            model,
            runs: bucket.runs,

            averageQuality:
              average(bucket.quality),

            averagePassRate:
              average(bucket.passRate),

            averageLatencyMs:
              average(bucket.latency),

            totalCostUsd:
              bucket.cost.reduce(
                (sum, value) =>
                  sum + value,
                0
              ),

            averageCostUsd:
              average(bucket.cost),

            totalTokens:
              bucket.tokens.reduce(
                (sum, value) =>
                  sum + value,
                0
              )
          })
        );

      /*
       * ---------------------------------------------------------
       * SUMMARY
       * ---------------------------------------------------------
       */
      const completed =
        experiments.filter(
          (experiment) =>
            experiment.status ===
            "COMPLETED"
        );

      const failed =
        experiments.filter(
          (experiment) =>
            experiment.status ===
            "FAILED"
        );

      const qualityValues =
        experiments
          .map(
            (experiment) =>
              experiment.qualityScore
          )
          .filter(
            (value): value is number =>
              value !== null &&
              value !== undefined
          );

      const latencyValues =
        experiments
          .map(
            (experiment) =>
              experiment.avgLatencyMs
          )
          .filter(
            (value): value is number =>
              value !== null &&
              value !== undefined
          );

      const totalCost =
        experiments.reduce(
          (sum, experiment) =>
            sum +
            experiment.totalCostUsd,
          0
        );

      const totalTokens =
        experiments.reduce(
          (sum, experiment) =>
            sum +
            experiment.totalTokens,
          0
        );

      const latest =
        experiments.length
          ? experiments[
              experiments.length - 1
            ]
          : null;

      let baselineQuality:
        | number
        | null = null;

      const baselines = project.datasets.map(d=>d.baselineExperimentId).filter(Boolean);
      if (baselines.length === 1) {
        baselineQuality = experiments.find(e=>e.id===baselines[0])?.qualityScore ?? null;
      }

      const regressionPassedCount =
        experiments.filter(
          (experiment) =>
            experiment.regressionDelta != null && experiment.regressionPassed ===
            true
        ).length;

      const regressionFailedCount =
        experiments.filter(
          (experiment) =>
            experiment.regressionPassed ===
            false
        ).length;

      return res.json({
        success: true,
        data: {
          summary: {
            totalRuns:
              experiments.length,

            completedRuns:
              completed.length,

            failedRuns:
              failed.length,

            averageQuality:
              average(qualityValues),

            averageLatencyMs:
              average(latencyValues),

            totalCostUsd:
              totalCost,

            totalTokens,

            latestQuality:
              latest?.qualityScore ??
              null,

            baselineQuality,

            regressionPassed:
              regressionPassedCount,

            regressionFailed:
              regressionFailedCount
          },

          trends,

          regressionHistory,

          evaluatorTrends,

          modelComparison
        }
      });
    } catch (error) {
      console.error(JSON.stringify({event:"Analytics error:"}));

      return res.status(500).json({
        success: false,
        message:
          "Failed to load project analytics"
      });
    }
  }
);

router.get(
  "/:id/datasets/:datasetId",
  async (req: AuthRequest, res) => {
    const projectId = String(req.params.id);
    const datasetId = String(req.params.datasetId);

    const dataset = await prisma.dataset.findFirst({
      where: {
        id: datasetId,
        project: {
          id: projectId,
          userId: req.userId!
        }
      },
      include: {
        testCases: true
      }
    });

    if (!dataset) {
      return res.status(404).json({
        success: false,
        message: "Dataset not found"
      });
    }

    res.json({
      success: true,
      data: dataset
    });
  }
);

router.post(
  "/:id/datasets/:datasetId/test-cases",
  async (req: AuthRequest, res) => {
    const projectId = String(req.params.id);
    const datasetId = String(req.params.datasetId);

    const parsed = createTestCaseSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        success: false,
        errors: parsed.error.flatten()
      });
    }

    const dataset = await prisma.dataset.findFirst({
      where: {
        id: datasetId,
        project: {
          id: projectId,
          userId: req.userId!
        }
      }
    });

    if (!dataset) {
      return res.status(404).json({
        success: false,
        message: "Dataset not found"
      });
    }

    const testCase = await prisma.testCase.create({
      data: {
        datasetId: dataset.id,
        input: parsed.data.input,
        expectedOutput: parsed.data.expectedOutput,
        metadata: parsed.data.metadata
          ? JSON.stringify(parsed.data.metadata)
          : null
      }
    });

    res.status(201).json({
      success: true,
      data: testCase
    });
  }
);

router.post(
  "/:id/datasets/:datasetId/test-cases/bulk",
  async (req: AuthRequest, res) => {
    const projectId = String(req.params.id);
    const datasetId = String(req.params.datasetId);

    const dataset =
      await prisma.dataset.findFirst({
        where: {
          id: datasetId,
          project: {
            id: projectId,
            userId: req.userId!
          }
        }
      });

    if (!dataset) {
      return res.status(404).json({
        success: false,
        message: "Dataset not found"
      });
    }

    const rawTestCases =
      Array.isArray(req.body)
        ? req.body
        : req.body?.testCases;

    if (!Array.isArray(rawTestCases)) {
      return res.status(400).json({
        success: false,
        message:
          "Expected an array of test cases or { testCases: [...] }"
      });
    }

    if (rawTestCases.length === 0) {
      return res.status(400).json({
        success: false,
        message: "No test cases provided"
      });
    }

    /*
     * Prevent accidentally sending an extremely
     * large request.
     */
    if (rawTestCases.length > 5000) {
      return res.status(400).json({
        success: false,
        message:
          "Maximum 5000 test cases can be imported at once"
      });
    }

    const parsedTestCases = [];

    for (let i = 0; i < rawTestCases.length; i++) {
      const parsed =
        createTestCaseSchema.safeParse(
          rawTestCases[i]
        );

      if (!parsed.success) {
        return res.status(400).json({
          success: false,
          message: `Invalid test case at row ${
            i + 1
          }`,
          errors:
            parsed.error.flatten()
        });
      }

      parsedTestCases.push(parsed.data);
    }

    try {
      const result =
        await prisma.testCase.createMany({
          data: parsedTestCases.map(
            (testCase) => ({
              datasetId: dataset.id,
              input: testCase.input,
              expectedOutput:
                testCase.expectedOutput ??
                null,
              metadata: testCase.metadata
                ? JSON.stringify(
                    testCase.metadata
                  )
                : null
            })
          )
        });

      return res.status(201).json({
        success: true,
        data: {
          imported: result.count
        },
        message: `${result.count} test cases imported successfully`
      });
    } catch (error) {
      console.error(JSON.stringify({event:"Bulk test case import error:"}));

      return res.status(500).json({
        success: false,
        message:
          "Failed to import test cases"
      });
    }
  }
);

router.post(
  "/:id/baseline/:experimentId",
  async (req: AuthRequest, res) => {
    const projectId = String(req.params.id);
    const experimentId = String(req.params.experimentId);

    const experiment = await prisma.experiment.findFirst({
      where: {
        id: experimentId,
        project: {
          id: projectId,
          userId: req.userId!
        }
      }
    });

    if (!experiment) {
      return res.status(404).json({
        success: false,
        message: "Experiment not found"
      });
    }

    if (experiment.status !== "COMPLETED" || experiment.qualityScore == null ||
        !experiment.snapshot || !experiment.regressionPassed) {
      return res.status(400).json({message:"Select a successful run created with snapshot support."});
    }
    const baseline = await prisma.dataset.update({
      where:{id:experiment.datasetId}, data:{baselineExperimentId:experiment.id}
    });

    res.json({
      success: true,
      data: baseline
    });
  }
);

router.delete(
  "/:id/evaluators/:evaluatorId",
  async (req: AuthRequest, res) => {
    const projectId = String(req.params.id);
    const evaluatorId = String(req.params.evaluatorId);

    const evaluator = await prisma.evaluator.findFirst({
      where: {
        id: evaluatorId,
        project: {
          id: projectId,
          userId: req.userId!
        }
      }
    });

    if (!evaluator) {
      return res.status(404).json({
        success: false,
        message: "Evaluator not found"
      });
    }

    await prisma.evaluator.delete({
      where: {
        id: evaluator.id
      }
    });

    res.json({
      success: true,
      message: "Evaluator deleted successfully"
    });
  }
);

/*
 * Generate a project-scoped CI token.
 *
 * The raw token is returned only once.
 * Only the SHA-256 hash is stored.
 */
router.post(
  "/:id/ci-token",
  async (req: AuthRequest, res) => {
    try {
      const projectId = String(req.params.id);

      const project = await prisma.project.findFirst({
        where: {
          id: projectId,
          userId: req.userId!
        }
      });

      if (!project) {
        return res.status(404).json({
          success: false,
          message: "Project not found"
        });
      }

      const rawToken =
        "evalops_ci_" +
        crypto.randomBytes(32).toString("hex");

      const tokenHash = crypto
        .createHash("sha256")
        .update(rawToken)
        .digest("hex");

      const tokenPrefix = rawToken.slice(0, 16);

      /*
       * Replace any existing CI token.
       */
      await prisma.projectCiToken.upsert({
        where:{projectId},
        create:{projectId,tokenHash,tokenPrefix},
        update:{tokenHash,tokenPrefix,revokedAt:null,createdAt:new Date()}
      });

      return res.status(201).json({
        success: true,
        data: {
          token: rawToken,
          tokenPrefix
        },
        message:
          "CI token generated successfully. Store it securely because it will not be shown again."
      });
    } catch (error) {
      console.error(JSON.stringify({event:"CI token generation error:"}));

      return res.status(500).json({
        success: false,
        message: "Failed to generate CI token"
      });
    }
  }
);

/*
 * Revoke the project's CI token.
 */
router.delete(
  "/:id/ci-token",
  async (req: AuthRequest, res) => {
    try {
      const projectId = String(req.params.id);

      const project = await prisma.project.findFirst({
        where: {
          id: projectId,
          userId: req.userId!
        }
      });

      if (!project) {
        return res.status(404).json({
          success: false,
          message: "Project not found"
        });
      }

      await prisma.projectCiToken.updateMany({
        where: {
          projectId,
          revokedAt: null
        },
        data: {
          revokedAt: new Date()
        }
      });

      return res.json({
        success: true,
        message: "CI token revoked successfully"
      });
    } catch (error) {
      console.error(JSON.stringify({event:"CI token revocation error:"}));

      return res.status(500).json({
        success: false,
        message: "Failed to revoke CI token"
      });
    }
  }
);

export default router;