const assert = require("node:assert/strict");
const {performance} = require("node:perf_hooks");
const {matchOutputs} = require("../apps/api/src/lib/validation.ts");
const {buildEvaluator} = require("@qubrid-evalops/eval-engine");

const cases = Array.from({length: 1000}, (_, i) => ({
  input: "Return period for item " + i + "?",
  expectedOutput: "30 days"
}));
const rows = cases.map(({input}, i) => ({input, output: i % 10 ? "30 days" : "60 days"})).reverse();
const evaluator = buildEvaluator("RULE", {exactMatch: true});

async function batch() {
  const start = performance.now();
  const outputs = matchOutputs(cases, rows);
  let passed = 0;
  for (const [i, item] of cases.entries()) {
    const result = await evaluator.evaluate({...item, actualOutput: outputs[i]});
    if (result.passed) passed++;
  }
  const ms = performance.now() - start;
  assert.equal(passed, 900);
  return ms;
}

async function main() {
  for (let i = 0; i < 10; i++) await batch();
  const samples = [];
  for (let i = 0; i < 100; i++) samples.push(await batch());
  samples.sort((a,b) => a-b);
  const rank = p => samples[Math.ceil(samples.length * p) - 1].toFixed(3);
  console.log("Offline response matching and exact scoring only, Node " + process.version);
  console.log("100 batches of 1,000 synthetic responses, 900 matches per batch");
  console.log("Batch median " + rank(.5) + " ms, p95 " + rank(.95) + " ms");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
