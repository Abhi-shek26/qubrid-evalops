const {mkdirSync,writeFileSync}=require("node:fs");
const {randomBytes}=require("node:crypto");
const path=require("node:path");
const dir=path.resolve(__dirname,"../.review-secrets");
mkdirSync(dir,{recursive:true,mode:0o700});
for(const key of ["sql_admin","sql_runtime","jwt","provider"]){
  try {
    const value=key==="provider"?"offline-review":"Ab5_"+randomBytes(32).toString("hex");
    writeFileSync(path.join(dir,key),value,{flag:"wx",mode:0o600});
    console.log("Created",key);
  } catch(e) {if(e.code!=="EEXIST")throw e;}
}
