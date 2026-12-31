import { requestLog, rateLimit, readiness } from "./middleware/operations";
import { redis } from "./lib/redis";
import { prisma } from "./lib/prisma";
import githubRoutes from "./routes/github";
import express from "express";
import cors from "cors";
import { config } from "./lib/config";
import authRoutes from "./routes/auth";
import projectRoutes from "./routes/projects";
import ciRoutes from "./routes/ci";

const app = express();
app.disable("x-powered-by");
app.use(requestLog);
app.use(cors({ origin: config.clientUrl, credentials: true }));
app.get("/api/v1/ready",readiness({
  sql:()=>prisma.$queryRawUnsafe("SELECT TOP 1 [snapshot] FROM [dbo].[Experiment] WHERE 1=0"),
  redis:()=>redis.ping(),
  worker:()=>redis.get("evalops:worker:alive")
}));
app.post(["/api/v1/auth/login","/api/v1/auth/register"],rateLimit(redis,"auth",15));
app.post(["/api/v1/ci/evaluate","/api/v1/projects/:id/evaluations","/api/v1/projects/:id/benchmarks"],rateLimit(redis,"runs",30));
app.post("/api/v1/projects/:id/ci-token",rateLimit(redis,"tokens",5));
app.use("/api/v1/github",githubRoutes);
app.use(express.json({ limit: "2mb" }));

app.get("/api/v1/health", (_req, res) => res.json({ success: true, service: "qubrid-evalops-api", time: new Date().toISOString() }));
app.use("/api/v1/auth", authRoutes);
app.use("/api/v1/projects", projectRoutes);
app.use("/api/v1/ci", ciRoutes);

app.use("/api", (_req, res) => res.status(404).json({ success: false, message: "Not found" }));

app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  if(res.headersSent) return _next(err);
  const status=(err as {status?:number})?.status;
  if(status===400 || status===413) return res.status(status).json({success:false,message:status===413?"Request too large":"Invalid request body"});
  console.error(JSON.stringify({event:"request_error",id:res.get("X-Request-ID")}));
  res.status(500).json({ success: false, message: "Internal server error" });
});

const port = process.env.PORT
  ? Number(process.env.PORT)
  : config.port;

app.listen(port, process.env.API_HOST || "0.0.0.0", () =>
  console.log(JSON.stringify({event:"api_ready",port}))
);
