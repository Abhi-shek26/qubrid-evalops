const test = require("node:test");
const assert = require("node:assert/strict");
const { createHash, randomUUID } = require("node:crypto");
const { mkdtempSync, readFileSync, writeFileSync, rmSync } = require("node:fs");
const path = require("node:path");
const run = require("node:util").promisify(require("node:child_process").execFile);
const express = require("express");

// Node runs this test file in its own process. Replace infrastructure only.
function stub(name, exports) {
  const id = require.resolve(name);
  require.cache[id] = { id, filename: id, loaded: true, exports };
}

test("application responses pass, regress and recover through the bundled action, routes and scoring worker", async t => {
  Object.assign(process.env, { JWT_SECRET: randomUUID(), QUBRID_API_KEY: "offline-review", EVALOPS_CI_LIMITS: "{}" });
  const token = randomUUID();
  const hash = createHash("sha256").update(token).digest("hex");
  const project = { id: "p", allowedQualityDrop: 2, evaluators: [{ type: "RULE", config: '{"exactMatch":true}' }] };
  const dataset = { id: "d", project, testCases: [
    { id: "a", input: "Return period?", expectedOutput: "30 days" },
    { id: "b", input: "Shipping?", expectedOutput: "Free" }
  ] };
  const rows = new Map();
  const db = {
    projectCiToken: { findUnique: async ({where}) => where.tokenHash === hash ? {projectId: "p"} : null },
    project: { findFirst: async ({where}) => where.id === project.id ? project : null },
    dataset: { findFirst: async () => dataset },
    experiment: {
      async create({data}) {
        const row = {...data, id: randomUUID(), status: "QUEUED", results: []};
        rows.set(row.id, row);
        return row;
      },
      findUnique: async ({where}) => ({...rows.get(where.id), project, dataset}),
      findFirst: async ({where}) => rows.get(where.id),
      async updateMany({where, data}) {
        Object.assign(rows.get(where.id), data);
        return {count: 1};
      }
    },
    evaluationResult: { create: async ({data}) => rows.get(data.experimentId).results.push(data) }
  };
  let processJob;
  stub("../apps/api/src/lib/prisma.ts", {prisma: db});
  stub("../apps/api/src/lib/redis.ts", {redis: {}});
  stub("@qubrid-evalops/db", {PrismaClient: class { constructor() { return db; } }});
  stub("ioredis", class {});
  stub("bullmq", {
    Queue: class { async add(name, data) { await processJob({name, data}); } },
    Worker: class { constructor(name, fn) { processJob = fn; } on() {} isRunning() { return false; } }
  });
  require("../workers/evaluation-worker/src/index.ts");
  const {startRun} = require("../apps/api/src/lib/runs.ts");
  const app = express();
  app.use(express.json());
  app.use("/api/v1/ci", require("../apps/api/src/routes/ci.ts").default);
  app.use("/api/v1/projects", require("../apps/api/src/routes/projects.ts").default);
  const server = app.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await require("node:events").once(server, "listening");
  const cwd = mkdtempSync(path.join(require("node:os").tmpdir(), "evalops-ci-"));
  t.after(() => rmSync(cwd, {recursive: true, force: true}));
  await run(process.execPath, [path.resolve("examples/support/run.cjs")], {cwd});
  const file = path.join(cwd, "responses.json");
  const outputs = JSON.parse(readFileSync(file, "utf8"));
  const baseline = await startRun("p", {datasetId: "d", name: "Baseline", outputs, useCache: false});
  assert.equal(rows.get(baseline.id).qualityScore, 100);
  dataset.baselineExperimentId = baseline.id;
  const summary = path.join(cwd, "summary.md");
  const env = {
    SystemRoot: process.env.SystemRoot, PATH: process.env.PATH,
    "INPUT_API-URL": "http://127.0.0.1:" + server.address().port,
    "INPUT_PROJECT-ID": "p", "INPUT_DATASET-ID": "d", "INPUT_CI-TOKEN": token,
    "INPUT_RESPONSES-FILE": file, GITHUB_STEP_SUMMARY: summary, GITHUB_REPOSITORY: "example/demo"
  };
  for (const [answer, score, label] of [["30 days",100,"Passed"], ["60 days",50,"Regression"], ["30 days",100,"Passed"]]) {
    outputs[0].output = answer;
    writeFileSync(file, JSON.stringify(outputs));
    writeFileSync(summary, "");
    env.GITHUB_RUN_ID = String(rows.size);
    const invocation = run(process.execPath, [path.resolve("github-action/dist/index.js")], {cwd, env, timeout: 25000});
    if (score === 50) {
      await assert.rejects(invocation, error => error.code === 1 && error.stdout.includes("regression failed"));
    } else await invocation;
    const result = [...rows.values()].at(-1);
    assert.equal(JSON.parse(result.ciMetadata).runId, env.GITHUB_RUN_ID);
    assert.equal(result.qualityScore, score);
    assert.equal(result.regressionDelta, score - 100);
    assert.equal(result.results.length, 2);
    assert.ok(readFileSync(summary,"utf8").includes(label));
  }
});
