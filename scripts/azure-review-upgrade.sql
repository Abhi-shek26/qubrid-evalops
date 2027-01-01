-- One-time upgrade for the existing Azure SQL EvalOps deployment.
-- Verify the restore point first. Run the whole batch during low traffic.
-- Default 0 reports only. Set to 1 in a reviewed copy to apply the upgrade.
DECLARE @apply bit = 0;
SET NOCOUNT ON;
IF @@TRANCOUNT <> 0 THROW 51000, 'Use a new query window without an open transaction.', 1;
IF DB_NAME() <> N'qubrid_evalops' OR CONVERT(int, SERVERPROPERTY('EngineEdition')) <> 5
    THROW 51001, 'Expected the qubrid_evalops Azure SQL database.', 1;
IF NOT EXISTS (SELECT 1 FROM dbo.Dataset WHERE id = N'cmtmr710l0003t8cwlfm09y4s')
    THROW 51002, 'Original CI dataset not found. Check the database and dataset.', 1;

DECLARE @expected TABLE (
    tbl sysname, col sysname, bytes smallint, nullable bit, allowAdd bit
);
INSERT INTO @expected VALUES
    ('Dataset','baselineExperimentId',2000,1,1),
    ('Experiment','snapshot',-1,1,1),
    ('Experiment','ciMetadata',-1,1,1),
    ('EvaluationResult','evaluatorResults',-1,1,1),
    ('EvaluationResult','actualOutput',-1,0,0),
    ('EvaluationResult','reason',-1,1,0);

SELECT e.tbl, e.col, TYPE_NAME(c.user_type_id) AS currentType,
       c.max_length AS currentBytes, e.bytes AS expectedBytes
FROM @expected e LEFT JOIN sys.columns c
  ON c.object_id = OBJECT_ID(N'dbo.' + e.tbl, 'U') AND c.name = e.col;
IF @apply = 0 RETURN;

SET XACT_ABORT ON;
SET LOCK_TIMEOUT 10000;
BEGIN TRY
    BEGIN TRANSACTION;
    IF EXISTS (
        SELECT 1 FROM @expected e LEFT JOIN sys.columns c
          ON c.object_id = OBJECT_ID(N'dbo.' + e.tbl, 'U') AND c.name = e.col
        WHERE OBJECT_ID(N'dbo.' + e.tbl, 'U') IS NULL
           OR (c.column_id IS NULL AND e.allowAdd = 0)
           OR (c.column_id IS NOT NULL AND
              (TYPE_NAME(c.user_type_id) <> 'nvarchar' OR c.is_nullable <> e.nullable
               OR c.is_computed = 1 OR (c.max_length <> e.bytes AND
                  (e.allowAdd = 1 OR c.max_length <> 2000))))
    ) THROW 51003, 'Unexpected schema. Review the column report before proceeding.', 1;

    IF COL_LENGTH('dbo.Dataset','baselineExperimentId') IS NULL
        ALTER TABLE dbo.Dataset ADD baselineExperimentId nvarchar(1000) NULL;
    IF COL_LENGTH('dbo.Experiment','snapshot') IS NULL
        ALTER TABLE dbo.Experiment ADD [snapshot] nvarchar(max) NULL;
    IF COL_LENGTH('dbo.Experiment','ciMetadata') IS NULL
        ALTER TABLE dbo.Experiment ADD ciMetadata nvarchar(max) NULL;
    IF COL_LENGTH('dbo.EvaluationResult','evaluatorResults') IS NULL
        ALTER TABLE dbo.EvaluationResult ADD evaluatorResults nvarchar(max) NULL;
    IF COL_LENGTH('dbo.EvaluationResult','actualOutput') = 2000
        ALTER TABLE dbo.EvaluationResult ALTER COLUMN actualOutput nvarchar(max) NOT NULL;
    IF COL_LENGTH('dbo.EvaluationResult','reason') = 2000
        ALTER TABLE dbo.EvaluationResult ALTER COLUMN reason nvarchar(max) NULL;

    IF EXISTS (
        SELECT 1 FROM @expected e LEFT JOIN sys.columns c
          ON c.object_id = OBJECT_ID(N'dbo.' + e.tbl, 'U') AND c.name = e.col
        WHERE c.column_id IS NULL OR c.max_length <> e.bytes OR c.is_nullable <> e.nullable
    ) THROW 51004, 'Schema verification failed.', 1;
    EXEC sys.sp_executesql N'SELECT TOP 1 [snapshot] FROM dbo.Experiment WHERE 1=0;';
    COMMIT TRANSACTION;
END TRY
BEGIN CATCH
    IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
    THROW;
END CATCH;
EXEC sys.sp_executesql N'
    SELECT ''Schema verified'' AS result,
           CASE WHEN baselineExperimentId IS NULL THEN ''Select a new baseline''
                ELSE ''Check baseline compatibility'' END AS nextStep
    FROM dbo.Dataset WHERE id = N''cmtmr710l0003t8cwlfm09y4s'';';
