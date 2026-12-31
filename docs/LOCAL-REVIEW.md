# EvalOps local review

This branch starts from 9a522b7. No database, remote workflow, token or deployment needs to change to run the local tests.

## Review the first milestone

1. After installing dependencies, run `npm run prisma:generate` and build the shared, llm-cache, qubrid-client and eval-engine workspaces with their build scripts.
2. Run `npm run test:review` from the repository root. The tests use an in-memory database and queue substitute, the real rule evaluator, a local HTTP server and the bundled GitHub Action. They do not exercise live GitHub, Redis, SQL Server or Qubrid.
3. Run `node examples/support/run.cjs` in a scratch checkout to produce responses.json in the working directory. The example calls a deterministic customer support function. Change the function to return 60 days to demonstrate a regression. The test suite already simulates this change.

## Windows launcher

Start the review Redis container first. Run `npm.cmd run dev:review` for Windows authentication or `npm.cmd run dev:review -- YOUR_SQL_USER` for a SQL login. Enter the password only at the hidden prompt. The launcher requires SQL Server on 127.0.0.1 port 1433 and a login that can access master and initialize qubrid_evalops_review. It creates that local database if missing and pushes the Prisma schema only into an empty database. An existing incompatible schema needs separate review. Append `--check-only` after the npm argument separator to stop after setup and verification.

The launcher overrides the Azure URL for its child processes without editing .env. Use this command each time, as the ordinary dev command still uses the original configuration. It uses Redis database 1, a new session secret on every start and any configured Qubrid key for model evaluations. Use rule-only uploaded responses to avoid provider charges.

## Try the UI on an isolated database

Use a disposable SQL Server database and isolated Redis instance with the existing configuration. For a new empty test database use Prisma db push against apps/api/prisma/schema.prisma. Check the target before running. The two original migrations both create the core tables, so do not replay the full history blindly. For an existing installation, compare a backup copy with the Prisma schema and review the additive 20261230000000_review migration first. It expects the prior current schema. No automatic database update is part of this branch.

After starting the web, API and worker services, create a project and add a dataset with these two cases.

| Input | Expected output |
| --- | --- |
| Return period? | 30 days |
| Shipping? | Free |

1. Use one RULE evaluator with exact matching and no input filter. Set the allowed drop to 2 percentage points under Settings & CI.
2. Select this dataset and paste the following responses into Settings & CI.

```json
[{"input":"Return period?","output":"30 days"},{"input":"Shipping?","output":"Free"}]
```

3. Run the evaluation and use Experiments to set the successful 100% run as baseline. Change 30 to 60 in the submitted answer only. Expect 50%, a drop of 50 percentage points and a failed experiment. A manual evaluation never creates a GitHub check.
4. Each dataset has one active baseline. Use separate datasets to keep simultaneous application and model baselines. Existing project-wide baselines remain stored for rollback. Create new baselines because old runs have no frozen settings. Changed cases, evaluators or execution mode require a new reference. CI rejects missing references. A first manual run can establish one.
5. Input matching requires unique exact strings. The submission must fit the API's 2 MB body limit. Only evaluator costs and timings are measured for imported answers. Snapshots contain submitted answers, test cases, evaluation rules and prompt settings. Use non-sensitive fixtures for this demo.

## Direct application API tests

Build the shared workspace before starting the API and worker. Start the standalone sample in a second terminal with `npm.cmd run demo:chatbot`. With the review launcher running, open Settings & CI, pick the two-case dataset above, and keep the request field `message` and response path `data.answer`. Run /chat and /changed in turn. The first matches the approved answers and the second changes the return window. Inspect each result to see the input, expected response, baseline answer and new output. A direct API run can share a baseline with uploaded application answers on the same suite.

The worker sends one JSON POST per case. It sends only the configured input field and never forwards project credentials. A failed request, redirect, timeout over 10 seconds, response over 256 KiB or missing string stops the run as an execution error. Recorded latency includes the API request. The platform cannot infer the client application's internal token usage or charges. Only evaluator costs are available.

To register your own trusted endpoint, add the following to the review root .env with the real project ID and exact URL, then restart the launcher.

```dotenv
EVALOPS_TARGETS='{"PROJECT_ID":["https://your-service.example/chat"]}'
```

Use an operator-controlled HTTPS endpoint without embedded credentials or query strings. Loopback HTTP on 127.0.0.1 is available only in development. When launching services separately, supply the same variable to both. The dashboard remembers the chosen mapping in this browser. Authentication headers, streaming responses and arbitrary nested request bodies are outside this version. CI continues to score the outputs produced by the PR job.

## GitHub setup after review

The existing workflow runs model evaluation using the trusted base revision of the action. Set EVALOPS_DATASET_ID as a repository variable and EVALOPS_API_URL, EVALOPS_PROJECT_ID and EVALOPS_CI_TOKEN as secrets. Use a reachable API and a baseline in model mode. The new action must be present on the base branch before using the new inputs.

For application evaluation, examples/support/workflow.yml is an inactive template. After publishing a reviewed action, pin its full SHA in place of REVIEWED_SHA. Copy the template into the client application's workflows, configure the protected evalops-review environment with required review and use an application baseline. Run the client adapter in the unprivileged first job. The second job reads the JSON artifact and scores it with the project credential. Do not run arbitrary PR code with that credential. Submitted responses are client-reported and can be fabricated. Use a trusted harness before relying on this as a mandatory merge gate.

Settings & CI polls experiment history every 15 seconds and links to the workflow. A failure before submission, a cancelled workflow or a polling timeout can differ from the recorded evaluation. GitHub remains authoritative for the workflow conclusion.

## Compare runs and benchmark models

Open Compare and select a dataset. Choose up to five existing runs to inspect results without spending credits. Case-level comparison needs identical frozen test cases, evaluator definitions and execution mode. A model run stores its prompt with a short content identifier. Reuse that revision in variant 1 without changing the project defaults.

To benchmark, configure two to five distinct model and prompt pairs. Enter provider model IDs and rates per million tokens. Confirming starts real uncached requests. Each batch freezes one suite and baseline, creates the experiments in a database transaction and submits the jobs in bulk. Rates apply to both generation and judge usage. Cached provider inputs use the standard input rate. An unpriced run has no comparable cost. Post-run cost limits do not prevent charges.

P95 uses the nearest rank across per-case generation or application response times, excluding judge calls. Uploaded application answers lack this metric. Thresholds are inclusive. Quality regression and threshold failures are separate checks. The review launcher also accepts a project-specific CI configuration in the root .env, for example:

```dotenv
EVALOPS_CI_LIMITS='{"PROJECT_ID":{"minQuality":90,"minPassRate":85}}'
```

Optional maxP95Ms and maxCostUsd are for measured model runs. CI rejects incompatible gates on uploaded responses. Restart after changing settings. See GITHUB-REVIEW.md for the repository integration.

## Worker reliability and repeatable local test

Open an experiment while it is queued or running. The authenticated progress stream reads the SQL result count every 750 ms while subscribed and reconnects after two minutes. Cancel stops scheduling after the current batch. In-flight requests may finish, save rows and incur charges. Terminal writes only apply to running jobs. Cancellation is terminal for the CI action too.

The worker processes up to three experiments concurrently. Each uses batches of three cases by default. Set EVALOPS_CASE_CONCURRENCY from 1 through 16 and restart to tune per-run parallelism. SQL conditionally claims queued runs to prevent processing the same experiment twice. A second submission with a new experiment ID is a new evaluation. Interrupted jobs fail instead of replaying completed model calls.

Application requests use one Idempotency-Key per experiment and test case. A 429 or 503 can retry twice with 250 and 500 ms backoff, honoring longer Retry-After intervals up to five seconds. Larger delays fail immediately. External endpoints must honor idempotency for side-effect protection. These retries exclude network timeouts and invalid JSON. Provider SDK retries are separate.

Execution failures are retained in BullMQ and indexed by ID in the Redis stream evalops:dead-letters (approximately 1000 entries). Inspect with XREVRANGE on the review Redis database. Re-run as a new experiment after fixing the cause. Quality failures and cancellations do not need replay.

### Local benchmark

Use a dedicated test account. Run the review launcher with default concurrency. Stop the demo chatbot so port 4317 is available. In a separate PowerShell session, set EVALOPS_REVIEW_EMAIL and EVALOPS_REVIEW_PASSWORD for the local test account and run `npm.cmd run bench:worker`. This creates a project, 60 test cases and three experiments on the local API. The temporary server simulates 100 ms latency, returns one 503 per first-case request and exits at the end. No model credentials are needed.

A local run observed 60/60 correct in 4.108 seconds from submission through final status and result retrieval, with three simultaneous requests and one recovered 503. Cancellation stopped another run at 12/60. An invalid response path failed without a score and produced a dead-letter record. These are synthetic application tests on one machine. They do not measure LLM throughput.

## Remaining work in priority order

| Milestone | Deliverable | Acceptance check |
| --- | --- | --- |
| 2. Reproducible setup | Reconcile existing migration histories on disposable databases, add service health checks and browser tests | Fresh and upgraded installations pass the demo without data loss |
| 3. Client integration | Trusted test harness with endpoint adapter, response mapping, destination restrictions and timeouts | Changing the checked-out code alone fails the affected case |
| 4. GitHub synchronization | GitHub App, verified webhooks, workflow generator, PR summary and manual dispatch | Cancelled and pre-submission failures appear separately from regressions |
| 5. Comparisons | Side-by-side experiments, prompt versions, weighted rules, schema checks and performance thresholds | Reproduce price, latency and quality comparisons on the same test suite |
| 6. Reliability follow-up | Cross-worker provider budgets, retention policy and recovery drills | Test multiple worker processes and sustained load |
