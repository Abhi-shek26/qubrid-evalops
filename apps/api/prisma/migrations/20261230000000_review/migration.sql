SET XACT_ABORT ON;
BEGIN TRANSACTION;
ALTER TABLE dbo.Dataset ADD baselineExperimentId NVARCHAR(1000) NULL;
ALTER TABLE dbo.Experiment ADD snapshot NVARCHAR(MAX) NULL, ciMetadata NVARCHAR(MAX) NULL;
IF COL_LENGTH('dbo.EvaluationResult','evaluatorResults') IS NULL
  ALTER TABLE dbo.EvaluationResult ADD evaluatorResults NVARCHAR(MAX) NULL;
ALTER TABLE dbo.EvaluationResult ALTER COLUMN actualOutput NVARCHAR(MAX) NOT NULL;
ALTER TABLE dbo.EvaluationResult ALTER COLUMN reason NVARCHAR(MAX) NULL;
COMMIT;
