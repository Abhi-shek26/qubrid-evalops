const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const {askApplication} = require("../workers/evaluation-worker/src/application.ts");
const {verifyTarget} = require("@qubrid-evalops/shared/dist/target");
const chatbot = require("../examples/support/server.cjs");

let base, server;
const target = path=>({url:base+path,inputField:"message",outputPath:"data.answer"});
test.before(async()=>{
  process.env.NODE_ENV="development";
  server=http.createServer((req,res)=>{
    if (req.url==="/redirect") return res.writeHead(302,{Location:"/chat"}).end();
    if (req.url==="/large") return res.end("x".repeat(262145));
    if (req.url==="/invalid") return res.end("invalid JSON");
    if (req.url==="/empty") return res.end('{"data":{"answer":"  "}}');
    if (req.url==="/custom") {
      let body="";
      req.on("data",chunk=>body+=chunk);
      req.on("end",()=>res.end(JSON.stringify({reply:JSON.parse(body).question})));
      return;
    }
    chatbot(req,res);
  });
  await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
  base="http://127.0.0.1:"+server.address().port;
  process.env.EVALOPS_TARGETS=JSON.stringify({demo:["/chat","/changed","/redirect","/large","/invalid","/empty","/custom"].map(p=>base+p)});
});
test.after(()=>server.close());
test("sample app changes only the return policy",async()=>{
  for(const [route,answer] of [["/chat","30 days"],["/changed","60 days"]]){
    const result=await askApplication("demo",target(route),"Return period?");
    assert.equal(result.text,answer);
    assert.ok(result.latencyMs>=0);
    assert.equal((await askApplication("demo",target(route),"Shipping?")).text,"Free");
  }
});
test("custom request and response mappings",async()=>{
  const result=await askApplication("demo",{url:base+"/custom",inputField:"question",outputPath:"reply"},"hello");
  assert.equal(result.text,"hello");
});
test("destination restrictions apply to exact project and URL",()=>{
  assert.throws(()=>verifyTarget("other",target("/custom")),/not enabled/);
  assert.throws(()=>verifyTarget("demo",target("/custom?extra=true")),/not enabled/);
  assert.throws(()=>verifyTarget("demo",{...target("/chat"),outputPath:"constructor"}));
});
test("bad responses and redirects stop scoring",async()=>{
  for (const [route,error] of [["/redirect",/302/],["/large",/256 KiB/],["/invalid",/JSON/],["/empty",/non-empty/]])
    await assert.rejects(askApplication("demo",target(route),"x"),error);
  await assert.rejects(askApplication("demo",{...target("/chat"),outputPath:"missing"},"x"),/Missing/);
});
