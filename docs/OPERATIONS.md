# Deployment and troubleshooting

[All guides](README.md) · [Local setup](LOCAL-REVIEW.md) · [Database checks](SQL-SERVER.md)

## Deploy the services

The hosted example uses a Next.js frontend, a Render backend and Azure SQL. An installation needs an API process and an evaluation worker sharing SQL and Redis. A frontend that renders successfully only proves the web process is reachable.

1. Provision SQL Server or Azure SQL and Redis. Review [schema compatibility](SQL-SERVER.md) on a staging copy and arrange backups. Keep application storage off the public internet where possible.
2. Install dependencies, generate Prisma Client and build the [shared packages](LOCAL-REVIEW.md#windows-with-existing-sql-server) before the API and worker. Build the relevant workspaces from the repository root. The [Dockerfile](../Dockerfile) shows the build order.
3. Supply each service's environment below. Build the web application with the final public API origin. Set the API's browser origin to the exact frontend origin, including scheme and port.
4. Start the API and worker processes. Check readiness before sending CI traffic. Sign in, read an existing dataset and run a [rule-only smoke test](../Sample-Test-Project.md).
5. Enable inference, application targets and GitHub integration separately. Monitor errors, queue growth, provider usage and SQL capacity. Document recovery procedures before relying on the service as a required merge check.

| Process | Build from repo root | Start from repo root |
| --- | --- | --- |
| API | `npm run build -w @qubrid-evalops/api` | `npm run start -w @qubrid-evalops/api` |
| Worker | `npm run build -w @qubrid-evalops/worker` | `npm run start -w @qubrid-evalops/worker` |
| Web | `npm run build -w @qubrid-evalops/web -- --webpack` | `npm run start -w @qubrid-evalops/web` |

## Configuration by process

See [the example environment](../.env.example) for placeholder syntax. Supply values through the hosting service's private configuration. Do not commit populated environment files, tokens, provider keys or PEM files.

| Process | Settings | Purpose |
| --- | --- | --- |
| Web build | `NEXT_PUBLIC_API_URL` | Public backend origin without `/api/v1`. Defaults to localhost:5000. Rebuild after changes |
| API | `CLIENT_URL`, `PORT`, `API_HOST` | Browser origin and listener. The default CORS configuration uses a single origin |
| API | `JWT_SECRET`, `JWT_EXPIRES_IN_SECONDS` | Stable random signing secret, at least 32 bytes in production. Default lifetime is seven days |
| API and worker | `DATABASE_URL`, `REDIS_URL`, `NODE_ENV` | Shared SQL, queue, cache and environment mode. Use `production` for a hosted installation |
| API and worker | `EVALOPS_TARGETS` | Optional [per-project URL allowlist](APPLICATIONS.md#register-your-own-endpoint) |
| Worker | `QUBRID_API_KEY`, `QUBRID_BASE_URL` | Model and judge access. `offline-review` disables provider calls for rule-only testing |
| Worker | `EVALOPS_CASE_CONCURRENCY`, `CACHE_TTL_SECONDS` | Case batch size (1–16, default 3) and response cache lifetime (default 3,600 seconds) |
| API | `EVALOPS_CI_LIMITS` | Optional [project-specific thresholds](EVALUATION.md#decide-what-should-fail) |
| API | `EVALOPS_GITHUB_APP_ID`, `EVALOPS_GITHUB_PRIVATE_KEY`, `EVALOPS_GITHUB_PROJECTS`, optional `GITHUB_WEBHOOK_SECRET` | [GitHub status synchronization](GITHUB-REVIEW.md) |

## Check service health

- [Hosted liveness](https://qubrid-evalops.onrender.com/api/v1/health) checks whether the API responds.
- [Hosted readiness](https://qubrid-evalops.onrender.com/api/v1/ready) checks SQL access, a Redis ping and the worker heartbeat. HTTP 503 means a dependency check failed.

```json
{"success":true,"checks":{"sql":true,"redis":true,"worker":true}}
```

A worker refreshes its heartbeat every ten seconds with a 30-second lifetime. A healthy heartbeat indicates at least one worker is present. It cannot confirm every replica, provider key, project or GitHub installation is healthy.

## Diagnose a failure

| Symptom | What to check |
| --- | --- |
| Login says **Cannot reach the API** | Open health and readiness. Confirm the deployed web build uses the public backend URL. Check `CLIENT_URL` against the exact site origin. A Vercel preview has a different origin from production |
| `sql: false` with Redis and worker healthy | Check the [SQL connection and schema](SQL-SERVER.md#diagnose-sql-readiness) from the backend environment |
| `redis: false` | Verify the connection, authentication, TLS requirements and reachability. Redis-backed rate limits can also return 503 |
| `worker: false` or queued jobs remain idle | Check for `worker_ready` and compare the API and worker Redis database numbers. Verify both use the same SQL database |
| Client gets 401 after a restart | Sign in again. The Windows launcher generates a new JWT signing secret each start |
| No compatible baseline | Approve a successful snapshot for the exact version, evaluator set and execution mode |
| API target rejected | Check the exact allowed URL on both services, request field and response string path |
| Failed without a score | Inspect the experiment error, worker log and provider status before diagnosing a regression |
| Missing or stale GitHub status | Check the two [GitHub dashboard feeds](GITHUB-REVIEW.md) and run attempt |
| Rate limited | Honor `Retry-After`. Default limits per source IP per 60 seconds are 15 authentication requests, 30 run submissions and 5 token generations |

## Reliability and measurement

The API records request ID, route, status and elapsed time. Correlate the `X-Request-ID` with logs, then follow the experiment ID in the worker. Avoid logging request bodies and secret values. Behind a proxy, multiple callers may share a rate-limit bucket. Review forwarding behavior for your deployment.

A worker handles up to three experiments concurrently. Each processes batches of three cases by default. Increasing concurrency can exhaust provider quotas or SQL connections. The authenticated progress stream samples stored case counts while open. Cancellation can leave in-flight work finishing and incurring charges.

Inspect `evalops:dead-letters` in the correct Redis database for execution failures. The stream is bounded approximately to 1,000 entries. Resolve the underlying cause and start a new experiment. A quality regression is a test result, so retrying it without a change rarely helps.

The [local benchmark guide](LOCAL-REVIEW.md#tests-and-benchmarks) separates worker timing from pure scoring. One recorded Node.js 20.19.5 run measured a 4.797 ms median and 6.618 ms p95 per 1,000-response batch in memory. It excluded model inference, SQL, Redis, network calls and browser rendering.
