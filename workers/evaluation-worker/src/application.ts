import { verifyTarget } from "@qubrid-evalops/shared/dist/target";

export async function askApplication(projectId:string, raw:unknown, input:string) {
  const target = verifyTarget(projectId,raw);
  const started = performance.now();
  const signal = AbortSignal.timeout(10000);
  let response: Response;
  try {
    response = await fetch(target.url,{
      method:"POST", redirect:"manual", signal,
      headers:{"Content-Type":"application/json","Accept":"application/json"},
      body:JSON.stringify({[target.inputField]:input})
    });
  } catch {
    throw new Error(signal.aborted ? "Application timed out after 10 seconds." : "Cannot connect to application.");
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel();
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
  return {text:value,latencyMs:Math.round(performance.now()-started)};
}
