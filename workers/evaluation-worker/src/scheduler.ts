export function parallelism(raw = process.env.EVALOPS_CASE_CONCURRENCY) {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 16 ? n : 3;
}

// Batches provide a cancellation boundary. Drain in-flight calls before propagating failure.
export async function runCases<T>(
  cases: T[], active:()=>Promise<boolean>,
  execute:(entry:T,index:number)=>Promise<void>, width=parallelism()
) {
  if (!Number.isInteger(width) || width < 1 || width > 16) throw Error("Invalid concurrency");
  for(let start=0;start<cases.length;start+=width){
    if(!await active()) return false;
    const settled=await Promise.allSettled(cases.slice(start,start+width)
      .map(async(entry,i)=>execute(entry,start+i)));
    const failed=settled.find(result=>result.status==="rejected");
    if(failed) throw failed.reason;
  }
  return true;
}

export class BusyApplication extends Error {
  constructor(public status:number, public waitMs:number){
    super("Application returned HTTP "+status);
  }
}

export async function retryBusy<T>(request:()=>Promise<T>,
  sleep=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))) {
  for(let attempt=0;;attempt++){
    try { return await request(); }
    catch(error) {
      if(!(error instanceof BusyApplication) || attempt>=2 || error.waitMs>5000) throw error;
      await sleep(Math.max(250*2**attempt,error.waitMs));
    }
  }
}
