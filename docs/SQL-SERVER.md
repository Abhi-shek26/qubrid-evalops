# SQL Server and Azure SQL

[All guides](README.md) · [Local setup](LOCAL-REVIEW.md) · [Operations](OPERATIONS.md)

## Identify the database first

| Launch method | How the target is chosen |
| --- | --- |
| `npm.cmd run dev:review` | Windows launcher forces `127.0.0.1:1433` and `qubrid_evalops_review` |
| `compose.review.yml` | The setup container prepares a database inside the SQL service |
| Ordinary workspace commands | Prisma uses the `DATABASE_URL` available to the command or process |
| Hosted API and worker | Each service must point to the same intended Azure SQL database |

Connecting to Azure SQL through SSMS gives the desktop client access. It does not redirect a deployed API, change an environment variable or grant a hosting provider network access.

## Safe initialization and upgrades

- **Empty development database** — prefer the [review launcher or Compose setup](LOCAL-REVIEW.md). They check the selected target before initialization. `npm.cmd run prisma:generate` creates the client code and does not create SQL tables.
- **Existing database** — take a verified backup or use a restored staging copy. Compare [the Prisma schema](../apps/api/prisma/schema.prisma) with the actual database and migration history before applying changes. The two original migrations overlap. Blindly replaying both can try to recreate existing tables.
- **Review upgrade** — inspect the [additive migration](../apps/api/prisma/migrations/20261230000000_review/migration.sql). It assumes a particular earlier schema. Some additions are unconditional, so replaying it against an upgraded database can fail. Have the database operator prepare the appropriate delta for the actual schema and test rollback.
- **After a deployment** — check readiness, open an existing project, compare row counts against the backup and score a small rule-only fixture. Keep schema administration separate from the runtime login.

Use this read-only query in SSMS on the intended connection to check the database and review columns. A null length can also mean your account lacks metadata visibility.

```sql
SELECT DB_NAME() AS database_name,
       COL_LENGTH('dbo.Dataset', 'baselineExperimentId') AS baseline_column,
       COL_LENGTH('dbo.Experiment', 'snapshot') AS snapshot_column,
       COL_LENGTH('dbo.Experiment', 'ciMetadata') AS ci_column,
       COL_LENGTH('dbo.EvaluationResult', 'evaluatorResults') AS evaluator_column;
```

## Existing Azure deployment only

The [guarded Azure upgrade](../scripts/azure-review-upgrade.sql) targets the original Azure SQL database and checks for the original CI dataset. It is a manual maintenance tool. The default flag of 0 prints a column report and returns before any schema change. New installations should use the setup instructions above.

For an upgrade, verify a restore point and review the report against the intended schema first. Only an authorized operator should change the flag to 1 in a reviewed copy. The script checks the current column definitions, adds missing review fields and widens supported output columns inside a transaction. It verifies the resulting columns and rolls back on error. It does not set a baseline. Confirm readiness and baseline compatibility separately.

## Diagnose SQL readiness

The API executes a read against `dbo.Experiment.snapshot`. A false SQL check can mean the server is unreachable, credentials are invalid, the account lacks access, the wrong database is selected or the schema is behind. The readiness probe is narrower than a full schema audit.

For Prisma `P1001`, check the hostname and port from the failing environment. On Windows use `Test-NetConnection 127.0.0.1 -Port 1433` for the local launcher. For Azure, verify the configured server, approved hosting egress or private networking, database name, TLS and account permissions. Keep the connection string in server secrets. Never paste credentials into an issue.

If the terminal reports an Azure hostname during a local review, stop before modifying the schema. Confirm which launcher or Prisma command you used. Standalone Prisma commands may load a different environment than `dev:review`.
