import { Request, Response, NextFunction } from "express";
import jwt from "jsonwebtoken";
import { config } from "../lib/config";

export interface AuthRequest extends Request { userId?: string; }

export function auth(req: AuthRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) return res.status(401).json({ success: false, message: "Unauthorized" });
  try {
    const token = header.slice(7);
    const decoded = jwt.verify(token, config.jwtSecret, {algorithms:["HS256"]});
    if(typeof decoded==="string" || typeof decoded.userId!=="string" || !decoded.userId.trim() ||
       typeof decoded.exp!=="number") throw Error("Invalid session");
    req.userId = decoded.userId;
    next();
  } catch {
    return res.status(401).json({ success: false, message: "Invalid or expired token" });
  }
}
