# GitHub workflow review

## Local demo

Open Settings & CI and choose Preview sample runs. These are display fixtures. The list of CI evaluations below them contains the project's recorded experiments. No GitHub credentials are needed to preview the layout.

## Optional live connection

A server operator maps each project to one repository. This version does not implement an OAuth installation wizard. Use a dedicated repository for each project because the feed includes the latest 20 runs of evalops.yml in that repository.

1. Install a GitHub App with Actions read access for the selected repository. Enable Actions write only for projects where the owner should be able to dispatch main. Subscribe to workflow_run events for faster refreshes.
2. Provide the following settings privately to the API process or the review launcher's ignored root .env. Replace all example values. Keep the PEM key on the server. Escaped newline sequences are supported.

```dotenv
EVALOPS_GITHUB_APP_ID=123
EVALOPS_GITHUB_PRIVATE_KEY="REPLACE_WITH_PRIVATE_PEM"
EVALOPS_GITHUB_PROJECTS='{"PROJECT_ID":{"repo":"owner/repository","installation":"456","dispatch":false}}'
GITHUB_WEBHOOK_SECRET=REPLACE_WITH_RANDOM_SECRET
```

3. Configure the optional App webhook to POST JSON to the public HTTPS API at /api/v1/github/webhook with the same secret. Signed events invalidate the Redis cache. The dashboard checks every 20 seconds and the cache expires after 60 seconds even without webhooks.
4. After publishing a reviewed version of the action, use its full commit SHA in Set up a client repository. Download evalops.yml and adapt the response job to run your app against your chosen dataset. The sample expects examples/support/run.cjs and writes responses.json. Use a trusted test harness when outputs must be independently verified.
5. In the client repo, set the EVALOPS_DATASET_ID variable. Protect the evalops-review environment with required reviewers. Supply EVALOPS_API_URL (reachable API origin), EVALOPS_PROJECT_ID and EVALOPS_CI_TOKEN as environment secrets. Review workflow edits before granting access to secrets. Use an approved application baseline. Place the workflow in .github/workflows/evalops.yml on main.
6. Restart the review launcher. Run on main is available only when dispatch is enabled, requires confirmation, and has a 30-second cooldown. This runs the main branch. PR jobs run on their own PR events.

GitHub supplies the workflow conclusion. EvalOps matches application evaluations by repository, workflow run ID and attempt. A cancelled or early failure may have no experiment. The action writes a quality summary in the Actions job. It does not publish comments on PRs.

## Local verification

Run npm.cmd run test:review. The GitHub tests use a local server and stubbed GitHub responses. Verify live synchronization separately after installing the App. No migration is required for this integration.
