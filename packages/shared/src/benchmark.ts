import {z} from "zod";

const percent=z.number().min(0).max(100);
const price=z.number().finite().min(0).max(1000000);
export const limitsSchema=z.object({
  minQuality:percent.optional(),
  minPassRate:percent.optional(),
  maxP95Ms:z.number().int().positive().optional(),
  maxCostUsd:price.optional()
}).strict();
export const benchmarkSchema=z.object({
  datasetId:z.string().min(1),
  limits:limitsSchema,
  variants:z.array(z.object({
    model:z.string().trim().min(1).max(200),
    systemPrompt:z.string().max(10000),
    inputCostPerMillion:price,
    outputCostPerMillion:price
  }).strict()).min(2).max(5)
}).strict().superRefine(({limits,variants},ctx)=>{
  if(new Set(variants.map(v=>JSON.stringify([v.model,v.systemPrompt]))).size!==variants.length)
    ctx.addIssue({code:"custom",message:"Each model and prompt combination must be unique."});
  if(limits.maxCostUsd!=null && variants.some(v=>!v.inputCostPerMillion || !v.outputCostPerMillion))
    ctx.addIssue({code:"custom",message:"Enter both token rates for each cost gate."});
});

export function performanceReport(
  limits:z.infer<typeof limitsSchema>,
  metrics:{qualityScore:number;passRate:number;totalCostUsd:number},
  rows:{latencyMs?:number|null}[]
) {
  const samples=rows.flatMap(r=>r.latencyMs==null?[]:[r.latencyMs]).sort((a,b)=>a-b);
  const p95Ms=samples.length && samples.length===rows.length ? samples[Math.ceil(samples.length*.95)-1] : null;
  const failures:string[]=[];
  if(limits.minQuality!=null && metrics.qualityScore<limits.minQuality) failures.push("Quality below "+limits.minQuality+"%");
  if(limits.minPassRate!=null && metrics.passRate<limits.minPassRate) failures.push("Pass rate below "+limits.minPassRate+"%");
  if(limits.maxP95Ms!=null && (p95Ms==null || p95Ms>limits.maxP95Ms))
    failures.push(p95Ms==null?"No latency measurements":"P95 above "+limits.maxP95Ms+" ms");
  if(limits.maxCostUsd!=null && metrics.totalCostUsd>limits.maxCostUsd) failures.push("Estimated cost above $"+limits.maxCostUsd);
  return {p95Ms,failures};
}
