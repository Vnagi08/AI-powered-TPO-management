import type { NextFunction, Request, Response } from "express";
import type { ZodError, ZodType } from "zod";
import { AppError } from "./errorHandler.js";

function toAppError(error: ZodError, fallback: string): AppError {
  return new AppError(400, error.issues.map((i) => `${i.path.join(".") || fallback}: ${i.message}`).join("; "));
}

/** Reads the query string through a schema. Express 5 makes req.query read-only, so this returns the result. */
export function parseQuery<T>(schema: ZodType<T>, req: Request): T {
  const result = schema.safeParse(req.query);
  if (!result.success) throw toAppError(result.error, "query");
  return result.data;
}

export function validateBody<T>(schema: ZodType<T>) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      next(toAppError(result.error, "body"));
      return;
    }
    req.body = result.data;
    next();
  };
}
