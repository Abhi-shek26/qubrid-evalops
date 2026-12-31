const { spawnSync, execFileSync } = require("node:child_process");
const { randomBytes } = require("node:crypto");
const { PrismaClient } = require("@qubrid-evalops/db");
const Redis = require("ioredis");
const path = require("node:path");
const concurrently = require("concurrently").default;
const http = require("node:http");
process.chdir(path.resolve(__dirname, ".."));

const db = "qubrid_evalops_review";
const host = "sqlserver://127.0.0.1:1433";
function connection(user) {
  let auth = "integratedSecurity=true";
  if (user) {
    if (!/^[a-zA-Z0-9_.@-]+$/.test(user)) throw Error("Invalid SQL username.");
    console.log("Enter the local SQL password (hidden).");
    const password = execFileSync("powershell.exe", ["-NoProfile", "-Command",
      "$s=Read-Host -AsSecureString; [Console]::OutputEncoding=[Text.Encoding]::UTF8; [Console]::Write([Net.NetworkCredential]::new('', $s).Password)"],
      {encoding:"utf8",stdio:["inherit","pipe","inherit"]});
    if (!password || /[{}\r\n]/.test(password)) throw Error("Empty password or unsupported brace/newline.");
    auth = "user="+user+";password={"+password+"}";
  }
  return host+";"+auth+";encrypt=true;trustServerCertificate=true;connectTimeout=6;database=";
}
async function query(url, fn) {
  const p = new PrismaClient({datasourceUrl:url});
  try { return await fn(p); } finally { await p.$disconnect(); }
}
function webRunning() {
  return new Promise(resolve=>{
    const req = http.get("http://localhost:3000/", res=>{
      let html="";
      res.on("data", chunk=>html+=chunk);
      res.on("end",()=>resolve(res.statusCode===200 && html.includes("Qubrid EvalOps")));
    });
    req.setTimeout(5000,()=>req.destroy());
    req.on("error",()=>resolve(false));
  });
}

async function main() {
  const user = process.argv.slice(2).find(arg=>arg!=='--check-only');
  const prefix = connection(user);
  const url = prefix+db;
  const redisUrl = "redis://127.0.0.1:6379/1";
  const redis = new Redis(redisUrl,{maxRetriesPerRequest:1,retryStrategy:()=>null});
  redis.on("error",()=>{});
  try { await redis.ping(); } finally { redis.disconnect(); }
  console.log("Redis ready. Checking local SQL Server using "+(user?"SQL login":"Windows authentication")+"...");
  await query(prefix+"master",async p=>{
    const [row]=await p.$queryRawUnsafe("SELECT DB_ID('qubrid_evalops_review') AS id");
    if (row.id===null) await p.$executeRawUnsafe("CREATE DATABASE [qubrid_evalops_review]");
  });
  const [state]=await query(url,p=>p.$queryRawUnsafe("SELECT DB_NAME() AS name, COUNT(*) AS tables FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_TYPE='BASE TABLE'"));
  if (state.name!==db) throw Error("Unexpected database. Stopped.");
  const env = {...process.env,DATABASE_URL:url,REDIS_URL:redisUrl};
  if (state.tables===0) {
    const result=spawnSync(process.execPath,["node_modules/prisma/build/index.js","db","push","--skip-generate","--schema","apps/api/prisma/schema.prisma"],{env,stdio:"inherit"});
    if(result.status!==0) throw Error("Schema setup failed.");
  }
  await query(url,async p=>{
    await p.dataset.findFirst({select:{baselineExperimentId:true}});
    await p.experiment.findFirst({select:{snapshot:true,ciMetadata:true}});
    await p.evaluationResult.findFirst({select:{evaluatorResults:true}});
  });
  console.log("Local review schema verified.");
  if(process.argv.includes("--check-only")) return;
  const config = require("dotenv").config({path:".env",processEnv:{}}).parsed ?? {};
  Object.assign(env,{EVALOPS_CASE_CONCURRENCY:process.env.EVALOPS_CASE_CONCURRENCY || config.EVALOPS_CASE_CONCURRENCY || "3",EVALOPS_TARGETS:process.env.EVALOPS_TARGETS || config.EVALOPS_TARGETS || "{}",NODE_ENV:"development",PORT:"5000",CLIENT_URL:"http://localhost:3000",
    JWT_SECRET:randomBytes(32).toString("hex"),QUBRID_API_KEY:config.QUBRID_API_KEY||"offline-review",
    QUBRID_BASE_URL:config.QUBRID_BASE_URL||"https://platform.qubrid.com/v1"});
  const apiEnv={...env,API_HOST:"127.0.0.1"};
  delete apiEnv.QUBRID_API_KEY;
  delete env.JWT_SECRET;
  for(const name of ["EVALOPS_CI_LIMITS","EVALOPS_GITHUB_PROJECTS","EVALOPS_GITHUB_APP_ID","EVALOPS_GITHUB_PRIVATE_KEY","GITHUB_WEBHOOK_SECRET"]) {
    apiEnv[name]=process.env[name] || config[name] || "";
    delete env[name];
  }
  const commands=[
    {name:"api",command:"npm.cmd run dev -w @qubrid-evalops/api",env:apiEnv},
    {name:"worker",command:"npm.cmd run dev -w @qubrid-evalops/worker",env}
  ];
  if (!await webRunning()) commands.push({name:"web",command:"npm.cmd run dev -w @qubrid-evalops/web -- --webpack --port 3000"});
  console.log("Open http://localhost:3000 once the API and worker are ready.");
  await concurrently(commands,{killOthersOn:["failure"]}).result;
}
main().catch(e=>{
  console.error("Local review did not start.",e.errorCode||e.code||e.name||"Service failed");
  if (e.name==="PrismaClientInitializationError") console.error("Verify local SQL authentication. For a SQL login use npm.cmd run dev:review -- YOUR_SQL_USER");
  else if(e.name==="Error") console.error(e.message);
  process.exitCode=1;
});
