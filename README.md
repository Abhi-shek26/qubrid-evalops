# Qubrid EvalOps

Qubrid EvalOps tests whether a change to an AI model, prompt, or application makes its answers worse. It scores a set of test questions, compares the results with an approved baseline, and shows which answers changed. In GitHub Actions, a quality drop beyond the allowed limit fails the pull request check.

[Try the guest demo](https://qubrid-evalops-web.vercel.app/demo) · [Open the dashboard](https://qubrid-evalops-web.vercel.app/) · [See a failed check and its fix](https://github.com/Abhi-shek26/qubrid-evalops/pull/6)

## Documentation

**The [`docs/` folder](docs/) contains the detailed project documentation.** Start with the [documentation index](docs/README.md) for a guided walkthrough, or jump directly to a topic.

| Goal | Guide |
| --- | --- |
| Get started | [Local setup](docs/LOCAL-REVIEW.md) · [First evaluation](Sample-Test-Project.md) |
| Understand the workflow | [System architecture](docs/ARCHITECTURE.md) · [Scoring and baselines](docs/EVALUATION.md) |
| Compare models and prompts | [Six-case model lab](docs/MODEL-LAB.md) |
| Test your own application | [Application integration](docs/APPLICATIONS.md) · [API reference](docs/API.md) |
| Run pull request checks | [GitHub Actions setup](docs/GITHUB-CI.md) · [Show workflow status in the dashboard](docs/GITHUB-REVIEW.md) |
| Deploy and troubleshoot | [Operations](docs/OPERATIONS.md) · [SQL Server and Azure SQL](docs/SQL-SERVER.md) |

## Try the guest demo in one minute

Open the [guest demo](https://qubrid-evalops-web.vercel.app/demo) and select **Policy regression**. The chatbot promises a 60-day return window instead of the approved 30 days. Its shipping answer is still correct, so one of two answers passes. The table shows the change from the baseline in percentage points (pp).

| Run | Return period | Shipping | Quality | Change | Decision |
| --- | --- | --- | ---: | ---: | --- |
| Approved baseline | 30 days | Free | 100% | — | Reference |
| Policy regression | 60 days | Free | 50% | −50 pp | Fail |
| Corrected prompt | 30 days | Free | 100% | 0 pp | Pass |

Raise **Allowed drop** from 2 to 50 percentage points (pp). The same wrong answer now clears the gate. Select **Reset demo**, then **Corrected prompt** to see the difference between relaxing a rule and fixing the answer.

The demo uses sample answers, latency, and costs. You can try it without an account or API key. To save real results, follow the [first evaluation guide](Sample-Test-Project.md).

## How EvalOps scores answers and reports results

```mermaid
flowchart TD
  UI["Next.js dashboard"] -->|Manual run| API["Express API"]
  GH["GitHub Actions"] -->|CI token and run metadata| API
  API -->|Freeze settings and baseline| DB[("SQL Server via Prisma")]
  API -->|Queue experiment| Q[("Redis and BullMQ")]
  Q --> W["Evaluation worker"]
  W --> S{"Answer source"}
  S --> M["Qubrid model"]
  S --> T["Approved application API"]
  S --> F["Uploaded responses"]
  M --> E["Rules or model judges"]
  T --> E
  F --> E
  E --> G["Quality delta and limits"]
  G -->|Case results and verdict| DB
  DB -->|Read through API| UI
  API -->|Polled experiment status| GH
  GH -.->|Optional GitHub App feed| API
```

1. **Define expected behavior.** A project groups datasets, evaluators and settings. A dataset version contains the inputs, expected outputs and optional context.
2. **Approve a reference.** Score a known-good run and select **Experiments → Set as Baseline**. Each dataset version can have one active baseline.
3. **Test a change.** The worker evaluates a frozen copy of the suite. With a 97.5% baseline and a 2 pp allowance, 95.5% passes the relative gate. A lower score fails it.
4. **Investigate the result.** Inspect individual cases and compare compatible runs. A team can also enforce minimum quality, minimum pass rate, maximum p95 latency or maximum estimated cost where measured.
5. **Decide whether to merge.** The Action returns a failed check on regression. Configure required checks in GitHub if the result should block merging. EvalOps does not merge PRs or switch production models.

## What the frontend shows

In **Settings & CI → GitHub**, **GitHub evaluations** lists experiments the API accepted for this project. **GitHub workflow runs** fetches repository-level conclusions through an optional GitHub App. If checkout fails before submission, GitHub can show a failure with no linked evaluation. Match the run ID and attempt before diagnosing a quality regression.

The [workflow on main](.github/workflows/evalops.yml) evaluates the configured model on PRs targeting `main`. To test changes in a client application, [generate answers from the PR and score them in a separate job](docs/GITHUB-CI.md#test-a-client-application). Clicking **Evaluate responses** in the dashboard creates an experiment only.

## Verified examples

| Evidence | Result | What it demonstrates |
| --- | --- | --- |
| [PR #5, attempt 3](https://github.com/Abhi-shek26/qubrid-evalops/actions/runs/52954741655) | 97.5% quality, 0 pp change | Hosted model check against four support cases |
| [PR #6, first commit](https://github.com/Abhi-shek26/qubrid-evalops/actions/runs/53103074311) | 50%, −50 pp, failed | The deployed worker rejected the wrong return period |
| [PR #6, corrected commit](https://github.com/Abhi-shek26/qubrid-evalops/actions/runs/53103122826) | 100%, 0 pp, passed | The same gate accepted the corrected answer |

PR #6 used two fixed answers and an exact-match rule on an isolated project. Its temporary credential was revoked. Use your own project for a rerun. These scores describe specific test suites and do not establish general model accuracy or inference throughput.

## Run a local check

From a fresh checkout with Node.js 22 and npm, run the following in PowerShell. On macOS or Linux use `npm` in place of `npm.cmd`.

```powershell
npm.cmd ci
npm.cmd run prisma:generate
npm.cmd run build -w @qubrid-evalops/shared
npm.cmd run build -w @qubrid-evalops/llm-cache
npm.cmd run build -w @qubrid-evalops/qubrid-client
npm.cmd run build -w @qubrid-evalops/eval-engine
npm.cmd run test:review
```

The [CI flow test](tests/ci-flow.test.cjs) runs the bundled Action, API routes and scoring worker with local substitutes for the queue and database. No GitHub token or paid inference is needed. For real SQL and Redis, follow the [local setup guide](docs/LOCAL-REVIEW.md).

[Browse the implementation](docs/ARCHITECTURE.md) · [All guides](docs/README.md)
