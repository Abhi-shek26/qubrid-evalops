// The PR job runs the checked-out application. No EvalOps token is needed here.
const {writeFileSync} = require("node:fs");
const answer = require("./support.cjs");
const inputs = ["Return period?", "Shipping?"];
Promise.all(inputs.map(async input=>({input,output:await answer(input)})))
  .then(rows=>writeFileSync("responses.json",JSON.stringify(rows,null,2)))
  .catch(error=>{console.error(error);process.exitCode=1});
