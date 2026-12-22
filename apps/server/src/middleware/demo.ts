import type { NextFunction, Request, Response } from "express";
import rateLimit from "express-rate-limit";
import { AppError } from "./errorHandler.js";

/** Rejects demo users. Must come after requireAuth. */
export function blockDemo(message: string) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    next(req.user?.isDemo ? new AppError(403, message) : undefined);
  };
}

/**
 * Hourly cap for demo users on actions that spend Gemini quota or add shared content.
 * Counted per account, not per IP: every visitor shares the same few demo accounts, so
 * this bounds the total cost. Real users are not affected.
 */
export function demoHourlyLimit(limit: number, action: string) {
  return rateLimit({
    windowMs: 60 * 60 * 1000,
    limit,
    skipFailedRequests: true, // rejected calls cost nothing and must not use up the shared quota
    skip: (req: Request) => !req.user?.isDemo,
    keyGenerator: (req: Request) => req.user?.id ?? "unknown",
    handler: (_req: Request, res: Response) => {
      res.status(429).json({ error: `The demo's hourly limit for ${action} has been reached — please try later.` });
    },
  });
}

/** One instance on purpose: screening a job and rescoring an applicant count toward the same cap. */
export const demoScreeningLimit = demoHourlyLimit(5, "AI screening");
