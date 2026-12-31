import { randomUUID, createHash } from "node:crypto";
import type { RequestHandler } from "express";
import type Redis from "ioredis";

export const requestLog:RequestHandler=(req,res,next)=>{
  const start=Date.now();
  const id=randomUUID();
  res.set({"X-Request-ID":id,"X-Content-Type-Options":"nosniff","Cache-Control":"no-store"});
  res.once("finish",()=>{
    // Log the Express route template, never request URLs, bodies or credentials.
    console.log(JSON.stringify({event:"http",time:new Date().toISOString(),id,
      method:req.method,route:req.route?.path ?? "unmatched",status:res.statusCode,ms:Date.now()-start}));
  });
  next();
};

export async function deadline<T>(promise:Promise<T>,ms=2500):Promise<T>{
  let timer:NodeJS.Timeout|undefined;
  try {
    return await Promise.race([promise,new Promise<never>((_,reject)=>{
      timer=setTimeout(()=>reject(Error("Dependency timeout")),ms);
    })]);
  } finally {clearTimeout(timer);}
}

const script = `
local n=redis.call('INCR',KEYS[1])
if n==1 then redis.call('EXPIRE',KEYS[1],60) end
return {n,redis.call('TTL',KEYS[1])}`;

export function rateLimit(redis:Pick<Redis,"eval">,group:string,limit:number):RequestHandler{
  return async(req,res,next)=>{
    const ip=createHash("sha256").update(req.ip || req.socket.remoteAddress || "unknown").digest("hex");
    try {
      const [n,ttl]=await deadline(redis.eval(script,1,"evalops:limit:"+group+":"+ip)) as number[];
      res.set({"RateLimit-Limit":String(limit),"RateLimit-Remaining":String(Math.max(0,limit-n))});
      if(n>limit){
        res.set("Retry-After",String(Math.max(1,ttl)));
        return res.status(429).json({success:false,message:"Too many requests. Try again shortly."});
      }
    } catch {
      return res.status(503).json({success:false,message:"Rate limiter unavailable."});
    }
    next();
  };
}

export function readiness(checks:Record<string,()=>Promise<unknown>>):RequestHandler{
  return async(_req,res)=>{
    const entries=await Promise.all(Object.entries(checks).map(async([key,check])=>{
      try {return [key,Boolean(await deadline(check()))] as const;}
      catch {return [key,false] as const;}
    }));
    const success=entries.every(([,ok])=>ok);
    res.status(success?200:503).json({success,checks:Object.fromEntries(entries)});
  };
}
