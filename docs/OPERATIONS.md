# EvalOps operations and deployment review

## Existing local review

Run npm.cmd run dev:review in the review checkout. It uses local SQL Server and Redis database 1. The API defaults to loopback in this launcher. The launcher generates a session key on each start, so log in again after restarting.

- http://localhost:3000 opens the dashboard.
- http://localhost:5000/api/v1/health checks API liveness.
- http://localhost:5000/api/v1/ready checks SQL schema access, Redis and a worker heartbeat. A missing dependency returns HTTP 503. The worker renews its Redis key every ten seconds with a 30-second lifetime. This reports fleet availability, not the health of every replica.

## Guest walkthrough

Open http://localhost:3000/demo or start just the frontend with `npm.cmd run dev -w @qubrid-evalops/web -- --webpack --hostname 127.0.0.1 --port 3200` and visit http://127.0.0.1:3200/demo. The Docker URL is http://localhost:3100/demo.

Compare the sample policy regression with the corrected prompt. At the default tolerance the score drops from 100% to 50% and the check fails. Raising the tolerance to 50 percentage points allows that drop. This read-only simulation uses no account, database, provider or GitHub workflow. Reload to reset it.

## Isolated Docker review

This stack is separate from docker-compose.yml and the local Windows database. It uses SQL Server Developer for development and testing only. Review the SQL Server license before starting. The Compose file sets ACCEPT_EULA=Y. Use Docker Desktop with Linux containers and sufficient memory for SQL Server and the Next.js build.

From the checkout root:

```powershell
npm.cmd run compose:prepare
npm.cmd run compose:check
docker compose -f compose.review.yml up --build -d
docker compose -f compose.review.yml ps -a
Invoke-RestMethod http://localhost:5100/api/v1/ready
# Once the services are healthy
npm.cmd run compose:check -- --live
```

The dashboard is at http://localhost:3100. Register a fresh test account. No data from Azure or the local Windows database is imported. The API and web ports bind to loopback. SQL Server and Redis have no published ports. The setup job should exit successfully before the worker starts.

The setup job creates a dedicated database and initializes an empty schema only. It grants the runtime SQL account read and write access to the application schema. It checks existing tables instead of automatically upgrading an existing database. Resolve the overlapping historical migrations on a disposable copy before upgrading any populated environment.

The preparation command creates missing files in .review-secrets without replacing existing files. These files are local plaintext secrets. Restrict access and preserve them with the database volume. Only setup and SQL receive the administrator password. Only the API receives the JWT key. Only the worker receives the provider secret. The placeholder disables model requests. Use uploaded responses with exact-match rules for an offline smoke test. To enable paid inference, replace the provider file privately and recreate the worker. The production-mode container does not expose the development loopback chatbot.

```powershell
docker compose -f compose.review.yml logs --tail 60 setup api worker
docker compose -f compose.review.yml down
```

Stopping this way retains named data volumes. Do not discard credentials while retaining the SQL volume. This is a local integration stack, not a public production deployment. Before external hosting, provision a licensed database, managed secrets, TLS, backup and restore tests, an approved origin and explicitly trusted proxy configuration. Set the frontend API origin at build time and the API client origin at runtime. Configure the optional GitHub App separately on the API.

## Request controls and diagnosis

Redis tracks fixed 60-second windows per source IP. Login and registration share 15 requests, evaluation and benchmark submissions share 30, and token generation allows five. One benchmark can include several model runs. These controls do not impose a spending cap. Behind a proxy, callers may share a bucket. Forwarded headers are not trusted by default.

A throttled request receives HTTP 429 and Retry-After. The limited routes return HTTP 503 when the limiter is unavailable. Request logs include a generated X-Request-ID, route template, HTTP status and elapsed milliseconds. They exclude raw URLs, tokens and bodies. Worker logs identify experiments and jobs. Check Redis stream evalops:dead-letters for execution failures.

Run npm.cmd run test:review after building the shared packages. See LOCAL-REVIEW.md for benchmark and test instructions, and GITHUB-REVIEW.md for integration permissions and simulated workflow examples.
