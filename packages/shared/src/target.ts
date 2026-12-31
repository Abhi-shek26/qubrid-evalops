import { z } from "zod";

const field = z.string().regex(/^[a-zA-Z_][a-zA-Z_0-9]{0,63}$/)
  .refine(key => !["__proto__", "constructor", "prototype"].includes(key));
export const targetSchema = z.object({
  url: z.string().url().max(512),
  inputField: field,
  outputPath: z.string().max(256).refine(path => path.split(".").every(k => field.safeParse(k).success))
}).strict();
export type Target = z.infer<typeof targetSchema>;

// Only the operator may extend the destination list. Never use request-supplied credentials.
export function allowedTargets(projectId: string): string[] {
  const demo = process.env.NODE_ENV === "development"
    ? ["http://127.0.0.1:4317/chat", "http://127.0.0.1:4317/changed"] : [];
  let configured: unknown;
  try { configured = JSON.parse(process.env.EVALOPS_TARGETS || "{}"); }
  catch { throw new Error("Invalid EVALOPS_TARGETS configuration"); }
  if (!configured || typeof configured !== "object" || !Object.hasOwn(configured, projectId)) return demo;
  const list = (configured as Record<string,unknown>)[projectId];
  if (!Array.isArray(list)) throw new Error("Invalid project target list");
  return demo.concat(list.filter(value => {
    if (typeof value !== "string") return false;
    try {
      const url = new URL(value);
      return url.href === value && !url.username && !url.password && !url.search && !url.hash &&
        (url.protocol === "https:" || (process.env.NODE_ENV === "development" &&
          url.protocol === "http:" && url.hostname === "127.0.0.1"));
    } catch { return false; }
  }));
}

export function verifyTarget(projectId:string, raw:unknown): Target {
  const target = targetSchema.parse(raw);
  if (!allowedTargets(projectId).includes(target.url))
    throw new Error("Endpoint is not enabled for this project.");
  return target;
}
