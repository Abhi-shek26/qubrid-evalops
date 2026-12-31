# GitHub CI integration

## Verify locally

Run `node --require tsx/cjs --test tests/ci-flow.test.cjs` from the checkout root with dependencies installed and the workspace packages built. This check is also part of `npm.cmd run test:review`.

The test establishes a 100% application baseline from the support example. It runs the packaged Action against loopback Express routes and the scoring worker. A wrong return period lowers the score to 50%, produces a regression summary and exits with code 1. The corrected response restores 100% and exits with code 0. The test uses in-memory database and queue substitutes. It does not exercise GitHub hosting, SQL, Redis or provider inference.

## Verify the hosted model check

On a pull request targeting `main`, open **Checks → AI Regression Test**. The job runs the Action from the base commit. To verify an Action change after merging, use a subsequent pull request and check its job summary for the result, quality score and change in percentage points. A missing score is not a zero.

The repository variable `EVALOPS_DATASET_ID` overrides the original dataset in `Abhi-shek26/qubrid-evalops`. Other repositories must configure their own dataset. Each live check can consume model credits.

Open **Settings & CI** in the EvalOps project linked to the same API and repository. Match the GitHub run ID and attempt with the recorded evaluation. A local SQL database does not automatically receive experiments from a hosted API. **Preview sample runs** only shows example data.

## Connect a client repository

Follow [GitHub workflow review](GITHUB-REVIEW.md) to install the App for dashboard visibility and generate the two-job workflow. Run the client code in an unprivileged job. Send its responses to the pinned Action from a separate protected job. The checked-in workflow in this repository checks out the base commit and omits uploaded responses, so it evaluates the configured model and cannot detect changes to a client's PR code by itself.

Configure the following Action inputs in the protected job.

| Input | Value |
| --- | --- |
| `api-url` | `secrets.EVALOPS_API_URL` for the reachable API origin |
| `project-id` | `secrets.EVALOPS_PROJECT_ID` |
| `dataset-id` | `vars.EVALOPS_DATASET_ID` |
| `ci-token` | `secrets.EVALOPS_CI_TOKEN` issued for this project |
| `responses-file` | Path to the downloaded JSON array of input and output pairs for application checks |

Keep the model provider key on the worker. Choose an approved baseline with the same test cases, evaluators and execution mode. Use one response per unique input.

To verify the live integration, open a test PR that changes the return period and confirm the failed check, score and run link in Settings & CI. Fix the response on the same PR and confirm a passing check. Match the workflow run ID and attempt before attributing a failure to a score drop. Infrastructure failures can also produce a failed workflow.
