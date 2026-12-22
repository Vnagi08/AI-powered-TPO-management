import type { Request } from "express";
import { AppError } from "../middleware/errorHandler.js";

/** Reads a named route param. Express 5 types params as string | string[] because wildcards match lists. */
export function getParam(req: Request, name: string): string {
  const value = req.params[name];
  if (typeof value !== "string") {
    throw new AppError(400, `Missing or invalid route parameter: ${name}`);
  }
  return value;
}
