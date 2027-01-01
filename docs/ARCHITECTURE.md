# Architecture and source map

[All guides](README.md) · [System diagram](../README.md#how-an-answer-reaches-a-pull-request) · [API reference](API.md)

## Follow one experiment

Suppose an application returns **60 days** for a policy that says **30 days**. The system must preserve what was tested, report why it failed and let CI distinguish that failure from an unavailable service.

1. **Submit.** The Next.js client submits an owner-authenticated request. The GitHub Action uses a project token and attaches CI metadata. Both paths call the same run creation code. The API verifies ownership, dataset membership and inputs. CI additionally requires a compatible baseline.
2. **Freeze.** The API snapshots the test cases, evaluator definitions and execution mode. It also records the configuration, applicable baseline, limits and supplied responses or target. The worker reads that snapshot, so later edits cannot silently change a queued test.
3. **Queue.** Prisma inserts an experiment in SQL Server. BullMQ receives its experiment ID as the job ID. If enqueueing fails, the API marks still-queued rows failed. A benchmark creates its run rows in a database transaction and then submits the jobs in bulk. SQL and Redis do not share a transaction.
4. **Execute.** The worker conditionally claims a queued run and processes batches of cases. It reads uploaded text, calls an approved endpoint or requests a model completion. The evaluation engine applies each configured evaluator. Results include actual answers, reasons and available usage metrics.
5. **Decide.** The worker aggregates scores, compares quality with the frozen baseline and applies any additional limits. The rule-only example scores the wrong return period at zero and correct shipping at one. Their mean gives 50% quality.
6. **Report.** The dashboard can show progress and case-level details. The Action polls for the verdict. Separately, the API can query GitHub for workflow conclusions and match them to recorded evaluations.

## Experiment lifecycle

```mermaid
stateDiagram-v2
    [*] --> QUEUED: Accepted
    QUEUED --> RUNNING: Worker claims job
    QUEUED --> FAILED: Enqueue error
    QUEUED --> CANCELLED: Owner cancels
    RUNNING --> COMPLETED: Checks pass
    RUNNING --> FAILED: Regression, limit or execution error
    RUNNING --> CANCELLED: Owner cancels
    COMPLETED --> [*]
    FAILED --> [*]
    CANCELLED --> [*]
```

A failed quality gate can have a complete set of results. An execution error may have only partial results. Cancellation stops new batches. In-flight calls may still finish, save results and cost money. A rerun creates a new experiment.

## What persists where?

| Store | Responsibility | Operational consequence |
| --- | --- | --- |
| SQL Server or Azure SQL | Users, projects, dataset versions, cases, evaluator settings, experiments, results and project token hashes | Back up before migrations. Treat snapshots and outputs as application data |
| Redis | BullMQ jobs, worker heartbeat, rate limits, response cache, GitHub feed cache and dead-letter index | API and worker need the same Redis instance and database |
| GitHub | Workflow execution, attempt, logs and conclusion | A failure can exist even if the API never received a request |
| Browser | User session and local UI choices | A different deployment or local database can show different projects |

## Three different caches

- **Completion cache.** The [LLM cache](../packages/llm-cache/src/index.ts) keys responses by project, namespace, model, messages and generation parameters. A cache hit avoids generation. The returned answer still goes through evaluation. CI disables the application's completion cache.
- **Provider prompt caching.** Cached input tokens are recorded when the provider supplies that information. A request can still reach the provider.
- **Workflow feed cache.** The GitHub feed is cached in Redis for 60 seconds. It has no effect on model quality. Optional signed webhook events invalidate it.

## Where to change behavior

| Question | Start with |
| --- | --- |
| Which project screens exist? | [Project pages](../apps/web/app/projects/) and [guest fixtures](../apps/web/lib/guest.ts) |
| Which routes and request limits apply? | [Express server](../apps/api/src/server.ts) and [project routes](../apps/api/src/routes/projects.ts) |
| Why was a submission rejected? | [Run creation](../apps/api/src/lib/runs.ts), [baseline and response validation](../apps/api/src/lib/validation.ts), [target allowlist](../packages/shared/src/target.ts) |
| How are results related? | [Prisma schema](../apps/api/prisma/schema.prisma) |
| Where are calls scheduled and scored? | [Worker](../workers/evaluation-worker/src/index.ts), [provider client](../packages/qubrid-client/src/index.ts), [engine](../packages/eval-engine/src/index.ts) |
| How do model comparisons work? | [Benchmark schema and gates](../packages/shared/src/benchmark.ts) |
| What makes a PR red? | [CI route](../apps/api/src/routes/ci.ts), [Action implementation](../github-action/src/index.ts), [workflow](../.github/workflows/evalops.yml) |
| Why does the dashboard differ from GitHub? | [Workflow feed](../apps/api/src/routes/github.ts), [matching component](../apps/web/components/GithubRuns.tsx) |
| How do I verify a change? | [Tests](../tests/) and [setup commands](LOCAL-REVIEW.md) |

The Action executes its bundled `dist/index.js`. After editing the TypeScript source, rebuild the Action workspace and review the bundle diff before publishing a commit that other repositories will pin.
