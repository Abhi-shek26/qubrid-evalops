# Local setup and verification

[All guides](README.md) · [First evaluation](../Sample-Test-Project.md) · [Troubleshooting](OPERATIONS.md)

Choose one stack. The Docker stack supplies SQL Server. The Windows launcher expects SQL Server to be installed already. Running `docker compose up -d` alone starts **Redis only**.

| Option | Dashboard | API | Storage |
| --- | --- | --- | --- |
| Guest UI only | [Port 3200](http://127.0.0.1:3200/demo) | None needed for `/demo` | Fixtures |
| Full review Compose | [Port 3100](http://localhost:3100) | [Readiness on 5100](http://localhost:5100/api/v1/ready) | Private SQL and Redis containers |
| Windows development | [Port 3000](http://localhost:3000) | [Readiness on 5000](http://localhost:5000/api/v1/ready) | Local SQL and Redis database 1 |

Use Node.js 22 with npm. Run the examples in PowerShell from the repository root. On other platforms use `npm` instead of `npm.cmd` for cross-platform scripts. If you already have a checkout, skip cloning.

```powershell
git clone https://github.com/Abhi-shek26/qubrid-evalops.git
Set-Location qubrid-evalops
```

## Full review Compose

Use Docker with Linux containers, Compose v2 and enough memory for SQL Server and the Next.js build. The [review stack](../compose.review.yml) sets `ACCEPT_EULA=Y` for SQL Server Developer. Review and accept its license before starting. Use this stack for development and testing only.

```powershell
npm.cmd run compose:prepare
npm.cmd run compose:check
docker compose -f compose.review.yml up --build -d
docker compose -f compose.review.yml ps -a
Invoke-RestMethod http://localhost:5100/api/v1/ready
```

The first build can take several minutes. The setup container should exit with code 0. Wait for readiness, then run `npm.cmd run compose:check -- --live`. Register a fresh local account at [localhost:3100](http://localhost:3100) and follow the [first evaluation](../Sample-Test-Project.md).

The preparation script creates missing files in `.review-secrets` without overwriting existing ones. Keep them private and retain them with the SQL volume. The worker starts in offline mode. Replace the provider file privately and recreate the worker only if you intend to run paid generation or model judging.

```powershell
docker compose -f compose.review.yml logs --tail 60 setup api worker
docker compose -f compose.review.yml down
```

The second command stops the stack and preserves its named volumes. SQL and Redis have no published ports. The dashboard and API bind to loopback.

## Windows with existing SQL Server

Install SQL Server with TCP enabled at `127.0.0.1:1433`. Your login needs access to `master` and permission to create or access `qubrid_evalops_review`. Start Docker for Redis. On a fresh checkout, install and build the packages first.

```powershell
npm.cmd ci
npm.cmd run prisma:generate
npm.cmd run build -w @qubrid-evalops/shared
npm.cmd run build -w @qubrid-evalops/llm-cache
npm.cmd run build -w @qubrid-evalops/qubrid-client
npm.cmd run build -w @qubrid-evalops/eval-engine
docker compose up -d
npm.cmd run dev:review
```

The [launcher](../scripts/local-review.cjs) uses Windows authentication by default. For a SQL login, substitute `npm.cmd run dev:review -- YOUR_SQL_USER` and enter the password at the hidden prompt. For setup and verification without launching services use `npm.cmd run dev:review -- --check-only`. This can still create and initialize an empty review database.

Look for `api_ready`, `worker_ready` and the Next.js ready message. Check the API in another terminal.

```powershell
Invoke-RestMethod http://localhost:5000/api/v1/ready | ConvertTo-Json
```

Expect `success`, `checks.sql`, `checks.redis` and `checks.worker` to be true. Open [localhost:3000](http://localhost:3000). The launcher generates a fresh session secret each start, so a previous browser login may need refreshing. Stop with Ctrl+C, then `docker compose stop redis` if you no longer need Redis.

The launcher overrides SQL and Redis for its child processes. It does not rewrite your Azure connection string. It reads selected settings, including `QUBRID_API_KEY`, from the ignored root `.env`. Leave the key absent for rule-only work. The ordinary `npm run dev` script starts each workspace with its own environment and does not perform these isolation checks.

## Guest UI only

Install dependencies with `npm.cmd ci`. Run `npm.cmd run dev -w @qubrid-evalops/web -- --webpack --hostname 127.0.0.1 --port 3200` and visit [the demo](http://127.0.0.1:3200/demo). Other screens need a working API.

## Tests and benchmarks

After the package builds above, choose the check that matches your change.

| Command | What it exercises |
| --- | --- |
| `npm.cmd run test:review` | Action, API contracts, guest demo, GitHub synchronization, scoring, scheduling and operations with local test doubles |
| `node --require tsx/cjs --test tests/ci-flow.test.cjs` | A real bundled Action process against loopback API routes and the scoring worker, using in-memory queue and database substitutes |
| `npm.cmd run build` | Workspace builds, including the Action bundle and web application |
| `npm.cmd run bench:scoring` | 100 measured batches of 1,000 synthetic responses after warm-up. Each batch expects 900 matches |
| `npm.cmd run bench:worker` | A local 60-case exercise covering HTTP retries, cancellation and invalid output paths |

For the worker exercise start the Windows stack, stop the sample chatbot to free port 4317, and supply `EVALOPS_REVIEW_EMAIL` and `EVALOPS_REVIEW_PASSWORD` through your local environment for a dedicated test account. The script creates a project and three experiments. It simulates 100 ms responses and a transient 503.

One recorded local worker run completed 60/60 cases in 4.108 seconds with three concurrent requests and one recovered 503. A separate cancellation stopped at 12/60. The invalid path produced a dead-letter record. These figures describe that synthetic setup. They do not estimate live LLM throughput.
