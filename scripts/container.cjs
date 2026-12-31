const fs = require("node:fs");
const {spawnSync} = require("node:child_process");
const {PrismaClient} = require("@qubrid-evalops/db");
const role=process.argv[2];
const secret=name=>fs.readFileSync("/run/secrets/"+name,"utf8").trim();
function password(name){
  const value=secret(name);
  if(!/^[A-Za-z0-9_-]{32,96}$/.test(value)) throw Error("Invalid secret format");
  return value;
}
const url=(database,user,pass)=>"sqlserver://sql:1433;encrypt=true;trustServerCertificate=true;database="+database+";user="+user+";password="+pass;
const db="evalops_container";
async function connect(datasourceUrl,callback){
  const client=new PrismaClient({datasourceUrl});
  try {return await callback(client);} finally {await client.$disconnect();}
}
async function init(){
  const admin=password("sql_admin");
  const runtime=password("sql_runtime");
  await connect(url("master","sa",admin),async client=>{
    await client.$executeRawUnsafe("IF DB_ID('evalops_container') IS NULL CREATE DATABASE [evalops_container]");
    // runtime is generated locally and limited to URL-safe alphanumerics above.
    await client.$executeRawUnsafe("IF SUSER_ID('evalops_runtime') IS NULL CREATE LOGIN [evalops_runtime] WITH PASSWORD='"+runtime+"'");
  });
  const adminUrl=url(db,"sa",admin);
  const [row]=await connect(adminUrl,c=>c.$queryRawUnsafe("SELECT COUNT(*) AS n FROM sys.tables WHERE is_ms_shipped=0"));
  if(row.n===0){
    const proc=spawnSync(process.execPath,["node_modules/prisma/build/index.js","db","push","--skip-generate","--schema","apps/api/prisma/schema.prisma"],
      {env:{...process.env,DATABASE_URL:adminUrl},stdio:"inherit"});
    if(proc.status!==0) throw Error("Schema installation failed");
  }
  await connect(adminUrl,async client=>{
    await client.$executeRawUnsafe("IF USER_ID('evalops_runtime') IS NULL CREATE USER [evalops_runtime] FOR LOGIN [evalops_runtime]");
    await client.$executeRawUnsafe("GRANT SELECT,INSERT,UPDATE,DELETE ON SCHEMA::dbo TO [evalops_runtime]");
  });
  await connect(url(db,"evalops_runtime",runtime),async client=>{
    await client.experiment.findFirst();
    await client.evaluationResult.findFirst();
    await client.dataset.findFirst();
  });
  console.log("Review database verified");
}

async function main(){
  if(role==="init")return init();
  process.env.DATABASE_URL=url(db,"evalops_runtime",password("sql_runtime"));
  if(role==="api"){
    process.env.JWT_SECRET=password("jwt");
    require("../apps/api/dist/server.js");
  } else if(role==="worker"){
    process.env.QUBRID_API_KEY=secret("provider") || "offline-review";
    require("../workers/evaluation-worker/dist/index.js");
  } else throw Error("Unknown service");
}
main().catch(e=>{console.error("Container initialization failed",role,e.code||e.name);process.exitCode=1});
