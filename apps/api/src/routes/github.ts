import express, { Router } from "express";
import { auth, AuthRequest } from "../middleware/auth";
import { prisma } from "../lib/prisma";
import { redis } from "../lib/redis";
import { cacheKey, githubRuns, GitHubError, projectBinding, validSignature } from "../lib/github";

const router=Router();
router.post("/webhook",express.raw({type:"application/json",limit:"2mb"}),async(req,res)=>{
  if (!Buffer.isBuffer(req.body) || !validSignature(req.body,req.get("x-hub-signature-256")||"",
    process.env.GITHUB_WEBHOOK_SECRET||"")) return res.sendStatus(401);
  if(req.get("x-github-event")!=="workflow_run") return res.sendStatus(204);
  try {
    const event=JSON.parse(req.body.toString("utf8"));
    const repo=event.repository?.full_name;
    const installation=String(event.installation?.id);
    if(typeof repo!=="string" || !/^[\w.-]+\/[\w.-]+$/.test(repo) || !/^\d+$/.test(installation))
      return res.sendStatus(400);
    // Webhooks invalidate cached results only. The next read fetches GitHub's current state.
    await redis.del(cacheKey({repo,installation,dispatch:false}));
    res.sendStatus(204);
  } catch { res.sendStatus(400); }
});

router.use(auth);
router.all("/:projectId/runs",async(req:AuthRequest,res)=>{
  if (!["GET","POST"].includes(req.method)) return res.sendStatus(405);
  const id=String(req.params.projectId);
  const project=await prisma.project.findFirst({where:{id,userId:req.userId!},select:{id:true}});
  if(!project) return res.status(404).json({message:"Project not found"});
  const dispatch=req.method==="POST";
  try {
    const binding=projectBinding(id);
    if(!binding) return dispatch ? res.status(409).json({message:"No repository configured"})
      :res.json({success:true,data:{repo:null,runs:[]}});
    const key=cacheKey(binding);
    if(dispatch){
      if(!binding.dispatch) return res.status(403).json({message:"Manual runs disabled"});
      if(!await redis.set(key+":dispatch","1","EX",30,"NX"))
        return res.status(429).json({message:"Wait 30 seconds before starting another run."});
      await githubRuns(binding,true);
      await redis.del(key);
      return res.status(202).json({success:true,data:{accepted:true}});
    }
    const cached=await redis.get(key);
    const runs=cached?JSON.parse(cached):await githubRuns(binding);
    if(!cached) await redis.set(key,JSON.stringify(runs),"EX",60);
    res.json({success:true,data:{repo:binding.repo,dispatch:binding.dispatch,runs}});
  } catch(error) {
    res.status(502).json({message:error instanceof GitHubError ? error.message :
      "Cannot synchronize GitHub. Check server configuration and connectivity."});
  }
});
export default router;
