# Show GitHub status in the dashboard

[All guides](README.md) · [Configure the Action](GITHUB-CI.md) · [Server settings](OPERATIONS.md)

## What a client sees

Open **Settings & CI → GitHub**. Two lists answer different questions.

| Panel | Source | Scope | Refresh |
| --- | --- | --- | --- |
| **GitHub evaluations** | CI experiments in SQL | Current project, including quality and baseline delta | Every 15 seconds |
| **GitHub workflow runs** | GitHub Actions API through the server | Latest 20 runs of `evalops.yml` in the mapped repository | Every 20 seconds, subject to a 60-second server cache |

An evaluation can appear without a GitHub App. A workflow that fails **before** the API accepts a submission can appear only in the workflow list or on GitHub. **No linked evaluation** means the dashboard found no matching record for the same repository, run ID and attempt. A rerun can change the latest attempt shown by GitHub.

**Preview sample runs** renders local fixtures when no App is linked. It never creates an evaluation. The [public guest demo](https://qubrid-evalops-web.vercel.app/demo) is a separate simulation. Private project data requires signing in as the project owner.

## Connect a repository as the server operator

1. Register a GitHub App. Enable repository **Actions → Read-only** and keep mandatory metadata access. Install it on the intended repository. Record the numeric App ID and installation ID separately.
2. Generate a private key. Store its PEM in the API's secret manager. Both real line breaks and escaped `\n` are accepted. The App authenticates server-to-server without an end-user OAuth flow.
3. Find the project ID under **Settings & CI → GitHub**. Set these variables on the API runtime. The Windows launcher also reads them from the ignored root `.env`. Use raw values without shell quotes in a hosting dashboard.

```dotenv
EVALOPS_GITHUB_APP_ID=123
EVALOPS_GITHUB_PRIVATE_KEY="REPLACE_WITH_PRIVATE_PEM"
EVALOPS_GITHUB_PROJECTS='{"PROJECT_ID":{"repo":"owner/repository","installation":"456","dispatch":false}}'
```

4. Replace the placeholders with your own values. Keep the installation ID as a string. Add mappings to the same JSON object without discarding existing entries. Restart or redeploy the API. Neither the worker nor the browser needs the PEM.
5. Ensure `.github/workflows/evalops.yml` exists on the repository's default branch. Open the project GitHub panel. Check the repository link and compare one run against GitHub. A mapped repository with no runs should have an empty feed.

The API requests a short-lived installation token scoped to the selected repository. The feed is repository-wide. Prefer one dedicated repository per project when users must not see unrelated workflow metadata. Anyone with permission to inspect the project may still need separate GitHub access to follow private log links.

## Optional features

- **Faster refresh** — configure `GITHUB_WEBHOOK_SECRET` on the API and the same random secret on the App. Subscribe to `workflow_run` events using JSON at `https://api.example.com/api/v1/github/webhook`. The API verifies the raw request signature and invalidates the Redis cache. Without a webhook, polling still works.
- **Run on main** — requires `workflow_dispatch` in the target workflow, Actions write permission on the installation and `"dispatch":true` for this project. The API uses a 30-second cooldown. The [client template](../examples/support/workflow.yml) supports dispatch. The [default model workflow](../.github/workflows/evalops.yml) is PR-only. Leave dispatch disabled unless intentionally configured.

## Troubleshoot missing results

| Symptom | Check |
| --- | --- |
| No GitHub App linked | Check the exact project key in the API mapping. A CI token alone cannot populate this feed |
| GitHub HTTP 401 or 403 | Check the App ID, PEM, installation permissions and selected repository |
| GitHub HTTP 404 | Verify owner, repository, workflow filename and installation access |
| Stale status | Allow for polling and cache expiry. Check webhook delivery if enabled |
| Different status in each panel | Match the attempt, inspect the job log and compare timestamps. The workflow may fail after scoring |

[Frontend matching](../apps/web/components/GithubRuns.tsx) · [API routes](../apps/api/src/routes/github.ts) · [GitHub authentication and workflow lookup](../apps/api/src/lib/github.ts)
