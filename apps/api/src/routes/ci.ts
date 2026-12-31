import { Router } from "express";
import { ciAuth, CiAuthRequest } from "../middleware/ciAuth";
import { metadata, submission, startRun } from "../lib/runs";
import { z } from "zod";

const router = Router();
const request = submission.merge(metadata).extend({projectId:z.string().min(1)});
router.post("/evaluate",ciAuth,async (req:CiAuthRequest,res)=>{
  const parsed = request.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({message:"Invalid CI submission"});
  const {projectId,datasetId,outputs,...ci} = parsed.data;
  if (req.ciProjectId!==projectId) return res.status(403).json({message:"Wrong project"});
  try {
    const name = ci.pullRequestNumber ? "CI PR #"+ci.pullRequestNumber : "CI "+(ci.commitSha?.slice(0,8) ?? "Evaluation");
    const data = await startRun(projectId,{datasetId,outputs,name,useCache:false,ci});
    res.status(202).json({success:true,data});
  } catch(error) {
    res.status(400).json({message:error instanceof Error && error.name==="Error" && !("code" in error) ? error.message : "Cannot start evaluation"});
  }
});
export default router;
