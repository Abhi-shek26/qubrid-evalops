import { createHmac, timingSafeEqual } from "node:crypto";
import jwt from "jsonwebtoken";
import { z } from "zod";

const binding = z.object({
  repo:z.string().regex(/^[a-zA-Z0-9_-]+\/[a-zA-Z0-9_.-]+$/).refine(v=>![".",".."].includes(v.split("/")[1])),
  installation:z.string().regex(/^\d+$/),
  dispatch:z.boolean().default(false)
});
export type Binding = z.infer<typeof binding>;

export function projectBinding(id:string):Binding|null {
  const map = JSON.parse(process.env.EVALOPS_GITHUB_PROJECTS || "{}");
  return Object.hasOwn(map,id) ? binding.parse(map[id]) : null;
}

export function validSignature(body:Buffer, signature:string, secret:string) {
  if (!secret || !/^sha256=[0-9a-f]{64}$/.test(signature)) return false;
  const digest = createHmac("sha256",secret).update(body).digest();
  return timingSafeEqual(digest,Buffer.from(signature.slice(7),"hex"));
}

export const workflow = "evalops.yml";
export function cacheKey(b:Binding) {
  return "evalops:github:"+b.installation+":"+b.repo.toLowerCase();
}

const run = z.object({
  id:z.number().int().positive(), status:z.string(), conclusion:z.string().nullable(),
  run_attempt:z.number().int().optional(), head_sha:z.string(), created_at:z.string(),
  pull_requests:z.array(z.object({number:z.number().int().positive()})).nullish()
});
export function summarize(data:unknown) {
  return z.object({workflow_runs:z.array(run)}).parse(data).workflow_runs.map(r=>({
    id:String(r.id), attempt:r.run_attempt ?? 1, status:r.conclusion ?? r.status,
    sha:r.head_sha, pr:r.pull_requests?.[0]?.number, created:r.created_at
  }));
}

export class GitHubError extends Error {}
async function request(path:string, token:string, body?:unknown) {
  const response = await fetch("https://api.github.com"+path,{
    method:body?"POST":"GET", redirect:"error",signal:AbortSignal.timeout(10000),
    headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json",
      "Content-Type":"application/json","User-Agent":"qubrid-evalops"},
    body:body ? JSON.stringify(body):undefined
  });
  if (!response.ok) throw new GitHubError("GitHub HTTP "+response.status+". Check installation access and evalops.yml on main.");
  return response;
}

// Obtain a repository-scoped token for each cache miss. Never persist installation tokens.
export async function githubRuns(b:Binding, dispatch=false) {
  if (dispatch && !b.dispatch) throw new GitHubError("Manual runs are disabled.");
  const appId=process.env.EVALOPS_GITHUB_APP_ID;
  const key=process.env.EVALOPS_GITHUB_PRIVATE_KEY?.replace(/\\n/g,"\n");
  if (!appId || !key) throw new GitHubError("GitHub App credentials are missing on the server.");
  const now=Math.floor(Date.now()/1000);
  const signed=jwt.sign({iat:now-60,exp:now+480,iss:appId},key,{algorithm:"RS256"});
  const response=await request("/app/installations/"+b.installation+"/access_tokens",signed,{
    repositories:[b.repo.split("/")[1]], permissions:{actions:dispatch?"write":"read"}
  });
  const {token}=z.object({token:z.string().min(1)}).parse(await response.json());
  const path="/repos/"+b.repo+"/actions/workflows/"+workflow;
  if(dispatch) {
    await request(path+"/dispatches",token,{ref:"main"});
    return [];
  }
  return summarize(await (await request(path+"/runs?per_page=20",token)).json());
}
