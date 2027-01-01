# API contracts

[All guides](README.md) · [Architecture](ARCHITECTURE.md) · [Application integration](APPLICATIONS.md)

Use the API origin for your installation. Examples below use the Windows review API at `http://localhost:5000`. Substitute port 5100 for the isolated Docker stack. All routes in the tables are relative to `/api/v1`.

## Submit a real evaluation from PowerShell

Complete the [two-case exercise](../Sample-Test-Project.md) first. Read the project and dataset IDs in **Settings & CI → GitHub**. The following script uses a user account to submit the correct answers and poll the resulting experiment. Each submission creates a stored run. Use the rule-only project to avoid paid judges.

```powershell
$api = "http://localhost:5000/api/v1"
$project = "REPLACE_WITH_PROJECT_ID"
$dataset = "REPLACE_WITH_DATASET_ID"
$account = Get-Credential -Message "Enter your EvalOps email and password"
$loginBody = @{
  email = $account.UserName
  password = $account.GetNetworkCredential().Password
} | ConvertTo-Json
$login = Invoke-RestMethod -Method Post -Uri "$api/auth/login" -ContentType "application/json" -Body $loginBody
$headers = @{ Authorization = "Bearer $($login.data.token)" }
$body = @{
  datasetId = $dataset
  name = "Support API smoke test"
  useCache = $false
  outputs = @(
    @{ input = "Return period?"; output = "30 days" }
    @{ input = "Shipping?"; output = "Free" }
  )
} | ConvertTo-Json -Depth 5
$created = Invoke-RestMethod -Method Post -Uri "$api/projects/$project/evaluations" -Headers $headers -ContentType "application/json" -Body $body
$runId = $created.data.experimentId
if (!$runId) { throw "No experiment ID returned" }
foreach ($attempt in 1..60) {
  Start-Sleep -Seconds 2
  $run = (Invoke-RestMethod -Uri "$api/projects/$project/experiments/$runId" -Headers $headers).data
  if ($run.status -in @("COMPLETED","FAILED","CANCELLED")) { break }
}
$run | Select-Object status, qualityScore, passRate, regressionDelta, errorMessage
Remove-Variable account, loginBody, login, headers
```

An HTTP 202 response means accepted. The final status comes from the experiment. If the loop ends while it is still running, inspect that ID before submitting again. For a remote installation use HTTPS and keep credentials out of logs and source control.

## Select an answer source

- **Uploaded answers** — send `datasetId` and `outputs` as above. Inputs must exactly match unique dataset inputs. Each output is a non-empty string.
- **Direct endpoint** — replace `outputs` with `"target":{"url":"https://support.example.com/chat","inputField":"message","outputPath":"data.answer"}`. The server and worker must [allow this target](APPLICATIONS.md#register-your-own-endpoint).
- **Model generation** — omit both `outputs` and `target`. This can consume provider credits. The worker uses the project configuration.

## Route map

Owner routes require `Authorization: Bearer <user JWT>`. In these paths `:id` denotes the project ID. Replace each colon-prefixed parameter with the actual ID.

| Method and path | Purpose |
| --- | --- |
| `GET /health`, `GET /ready` | Public API liveness and dependency readiness |
| `POST /auth/register`, `POST /auth/login` | Create an account or obtain `data.token` |
| `GET /projects`, `POST /projects` | List owned projects or create one |
| `GET /projects/:id`, `PATCH /projects/:id/settings` | Read project or update model, prompt and tolerance |
| `POST /projects/:id/datasets` | Create a dataset |
| `GET /projects/:id/datasets/:datasetId` | Inspect a version |
| `POST /projects/:id/datasets/:datasetId/version` | Create the next version |
| `POST /projects/:id/datasets/:datasetId/test-cases/bulk` | Import a JSON array of cases |
| `GET /projects/:id/evaluators`, `POST /projects/:id/evaluators` | Inspect or add scoring definitions |
| `POST /projects/:id/evaluations`, `POST /projects/:id/benchmarks` | Submit one experiment or a batch |
| `GET /projects/:id/experiments`, `GET /projects/:id/analytics` | Read history or aggregate results |
| `GET /projects/:id/experiments/:experimentId` | Read one result. Also accepts a matching CI token for limited status information |
| `GET /projects/:id/experiments/:experimentId/progress` | Authenticated progress stream |
| `POST /projects/:id/experiments/:experimentId/cancel` | Cancel a queued or running experiment |
| `POST /projects/:id/baseline/:experimentId` | Approve a successful scored snapshot for its dataset |
| `POST /projects/:id/ci-token`, `DELETE /projects/:id/ci-token` | Issue or rotate the token, or revoke it |
| `GET /github/:id/runs`, `POST /github/:id/runs` | Read workflow history or request a permitted dispatch |

## CI authentication

`POST /api/v1/ci/evaluate` uses the project CI token as a bearer credential. It requires `projectId` and `datasetId` and accepts optional `outputs`. Supply the real GitHub metadata through the [packaged Action](../github-action/src/index.ts) so the dashboard can correlate runs. CI requires a compatible baseline, disables completion caching and accepts no direct endpoint target. Use the same token to poll the returned experiment ID.

The optional `POST /api/v1/github/webhook` uses the raw body and a signature secret. It does not accept a user JWT as a substitute. See [GitHub App setup](GITHUB-REVIEW.md).

## When a request fails

Check the HTTP status, response message and `X-Request-ID` where available. Common cases include validation or baseline errors (400), missing or rejected credentials (401), project mismatch (403), absent or inaccessible resources (404), oversized JSON (413), throttling (429) and unavailable dependencies (503). Respect `Retry-After`. [Operations](OPERATIONS.md) covers startup and worker failures.
