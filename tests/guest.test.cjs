const test=require("node:test");
const assert=require("node:assert/strict");
const {evaluate,cases,runs}=require("../apps/web/lib/guest.ts");
const {buildEvaluator}=require("@qubrid-evalops/eval-engine");

test("guest calculations match exact-match evaluator on all fixtures",async()=>{
  const evaluator=buildEvaluator("RULE",{exactMatch:true});
  for(const [i,run] of runs.entries()){
    const checks=await Promise.all(cases.map(({input,expected},j)=>evaluator.evaluate({
      input,expectedOutput:expected,actualOutput:run.answers[j]
    })));
    assert.equal(evaluate(i,2).quality,100*checks.filter(c=>c.passed).length/checks.length);
  }
  assert.deepEqual(runs.map((_,i)=>evaluate(i,2).passed),[true,false,true]);
});
test("guest threshold adjusts CI outcome without mutating scores",()=>{
  assert.equal(evaluate(1,49).passed,false);
  assert.equal(evaluate(1,50).passed,true);
  assert.equal(evaluate(1,50).quality,50);
  assert.equal(evaluate(1,2).delta,-50);
});
