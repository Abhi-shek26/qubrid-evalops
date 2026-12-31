import { BusyApplication, retryBusy } from "./scheduler";
import { verifyTarget } from "@qubrid-evalops/shared/dist/target";

export async function askApplication(projectId:string, raw:unknown, input:string, key?:string) {
  const start=performance.now();
  const text=await retryBusy(()=>request(projectId,raw,input,key));
  return {text,latencyMs:Math.round(performance.now()-start)};
}

async function request(projectId:string,raw:unknown,input:string,key?:string) {
  const target = verifyTarget(projectId,raw);

  const signal = AbortSignal.timeout(10000);
  let response: Response;
  try {
    response = await fetch(target.url,{
      method:"POST", redirect:"manual", signal,
      headers:{...(key?{"Idempotency-Key":key}:{}),"Content-Type":"application/json","Accept":"application/json"},
      body:JSON.stringify({[target.inputField]:input})
    });
  } catch {
    throw new Error(signal.aborted ? "Application timed out after 10 seconds." : "Cannot connect to application.");
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel();
    if (key && [429,503].includes(response.status)) {
      const header=response.headers.get("retry-after") ?? "0";
      const delay=/^\d+$/.test(header)?Number(header)*1000:Date.parse(header)-Date.now();
      throw new BusyApplication(response.status,Number.isFinite(delay)?Math.max(0,delay):0);
    }
    throw new Error("Application returned HTTP "+response.status+". Redirects are disabled.");
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      bytes += part.value.length;
      if (bytes > 262144) throw new Error("Application response exceeds 256 KiB.");
      chunks.push(part.value);
    }
  } finally {
    await reader.cancel().catch(()=>{});
  }
  let value: unknown;
  try { value = JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new Error("Application did not return valid JSON."); }
  for (const key of target.outputPath.split(".")) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value,key))
      throw new Error("Missing application response field: "+target.outputPath);
    value = (value as Record<string,unknown>)[key];
  }
  if (typeof value !== "string" || !value.trim()) throw new Error("Expected a non-empty text answer.");
  return value;
}
