# GitHub Actions · from a PR to a verdict

[All guides](README.md) · [Dashboard synchronization](GITHUB-REVIEW.md) · [Action inputs](../github-action/action.yml)

## Choose the signal you want

| | Model regression | Application regression |
| --- | --- | --- |
| Question | Does the configured model still meet the approved quality level? | Did the proposed code change the application's answers? |
| Source | [Workflow on main](../.github/workflows/evalops.yml) | [Two-job template](../examples/support/workflow.yml) |
| Answers | The worker calls the configured model | A PR job produces `responses.json` |
| Reference | Model baseline | Application baseline |
| Trigger | Pull request targeting `main` | Template supports PRs targeting `main` and manual dispatch |
| Cost | Uncached generation and any model judges | Client generation costs, plus any model judges |

The checked-in workflow checks out the **base commit** and invokes `./github-action`. It does not run the candidate chatbot code. A documentation-only PR can still trigger paid model inference. A change to the bundled Action itself takes effect in the base checkout after merging. Verify it on a subsequent PR.

## What happens on each run

```mermaid
sequenceDiagram
    participant GH as GitHub runner
    participant API as EvalOps API
    participant W as Worker
    participant UI as Dashboard
    GH->>API: POST /api/v1/ci/evaluate with project token
    alt Invalid token, input or baseline
        API-->>GH: Request rejected
        GH->>GH: Fail without a score
    else Accepted
        API-->>GH: 202 and experiment ID
        API->>W: Submit via BullMQ
        W->>W: Evaluate cases against snapshot
        W->>API: Results available through SQL
        loop Until terminal or polling limit
            GH->>API: Read experiment
            API-->>GH: Status and metrics
        end
        GH->>GH: Report summary and set exit status
    end
    UI->>API: Read recorded CI experiments
    opt Repository mapping configured
        API->>GH: Fetch workflow conclusions via GitHub App
        API-->>UI: Match repository, run ID and attempt
    end
```

The [Action](../github-action/src/index.ts) sends repository, run ID, attempt, commit and PR number when available. It polls up to 60 times with a two-second sleep between polls. A long run can outlast the Action. Inspect the final experiment before retrying a paid job.

## Configure credentials

1. Sign in to the deployed project and approve a completed baseline in **Experiments**. Use the same API, dataset version, evaluator set and execution mode as CI.
2. Under **Settings & CI → GitHub**, choose the CI dataset. Copy its project and dataset IDs. Generate a CI token for that project. Rotation replaces the current token, so coordinate existing workflows before doing it.
3. Set the values below in the GitHub repository. The checked-in model job uses repository secrets. The client template uses the protected `evalops-review` environment for the three secrets and a repository variable for the dataset.

| Action input | Source | Expected value |
| --- | --- | --- |
| `api-url` | Secret `EVALOPS_API_URL` | Reachable HTTPS API origin, e.g. `https://api.example.com`, without `/api/v1` |
| `project-id` | Secret `EVALOPS_PROJECT_ID` | Project that owns the baseline |
| `dataset-id` | Variable `EVALOPS_DATASET_ID` | Exact version ID from the dropdown |
| `ci-token` | Secret `EVALOPS_CI_TOKEN` | Project-scoped token, without a Bearer prefix |
| `responses-file` | Application job only | Path to the downloaded JSON array |

In `Abhi-shek26/qubrid-evalops`, the repository variable overrides the original dataset fallback. Forks must supply their own configuration. A GitHub-hosted runner cannot reach your laptop through `localhost`. Never put the model key, GitHub App key or a user session in the workflow.

## Verify the hosted model check

Open a pull request targeting `main` and select **Checks → AI Regression Test**. Read the job summary for the quality score and change in percentage points. The [hosted example](https://github.com/Abhi-shek26/qubrid-evalops/actions/runs/52954741655) passed on its third attempt. Check the attempt number when comparing reruns.

Open **Settings & CI → GitHub** in the project served by the same API as the workflow. Match the repository, run ID and attempt with the evaluation. A local SQL database does not automatically receive hosted results. **Preview sample runs** uses fixtures. A missing score is different from a measured zero.

## Test a client application

Start with the [two-case project](../Sample-Test-Project.md). Keep a separate application baseline if you already use model CI.

1. In the **client repository**, copy the [example runner](../examples/support/run.cjs) and [support function](../examples/support/support.cjs) under `examples/support/`. Run `node examples/support/run.cjs` and inspect the two rows in `responses.json`. Later replace the function with a call to your own application.
2. In EvalOps open **Settings & CI → GitHub → Download workflow template**. Enter a full reviewed 40-character commit SHA from the EvalOps repository. Alternatively copy [workflow.yml](../examples/support/workflow.yml) and replace `REVIEWED_SHA`. A concrete revision containing this Action is [b75cdc01ddd29589c22241fb02aaa74304b94602](https://github.com/Abhi-shek26/qubrid-evalops/commit/b75cdc01ddd29589c22241fb02aaa74304b94602). Review the revision before trusting it.
3. Save the workflow as `.github/workflows/evalops.yml` in the client repo. Use a dedicated client repo or review existing workflows first. This path is already occupied in EvalOps itself.
4. Protect the `evalops-review` environment with required review. The first job runs candidate code without the EvalOps credential and uploads only the response artifact. The scoring job downloads that artifact and invokes the pinned Action. Review workflow changes before releasing secrets. Skip untrusted fork submissions when secrets are unavailable.
5. Establish the workflow on the default branch. Open a test PR changing the return value to `60 days`. With a 100% reference and 2 pp tolerance, expect **50%, −50 pp, failed**. Restore `30 days` on that PR and expect **100%, 0 pp, passed**.
6. Open **Checks** on the PR, then the job summary. Compare its run ID and attempt with **Settings & CI → GitHub**. To block merges, require the relevant job in the repository's branch rules after validating the workflow.

A response artifact is a claim made by the submitting code. A contributor could hard-code the expected answers. For an independently enforced gate, use a trusted harness and controlled test inputs. The [draft PR #6](https://github.com/Abhi-shek26/qubrid-evalops/pull/6) deliberately supplied fixed answers to verify scoring and reporting. It did not exercise a live PR-built chatbot. Its demo token has been revoked.

## Diagnose a red check

| Observation | Inspect first |
| --- | --- |
| No experiment and no score | Workflow trigger, checkout, artifact, secrets, API reachability, project ownership and compatible baseline |
| Score with negative delta | Compare the wrong cases with the baseline, then check the allowed drop |
| Score above the relative floor but failed | Read the absolute [gate limits](EVALUATION.md#decide-what-should-fail) |
| Execution error or missing score | Inspect the worker, provider or application endpoint. Missing quality does not mean 0% |
| Cancelled or timed out | Check both GitHub and EvalOps. Stopping a runner can leave a queued evaluation running |
| Workflow succeeded but merge remains blocked | Check other required jobs and repository review rules |

The Action writes a job summary when it receives a completed or failed experiment. It does not post PR comments. For a free local check after [setup](LOCAL-REVIEW.md), run `node --require tsx/cjs --test tests/ci-flow.test.cjs`.
