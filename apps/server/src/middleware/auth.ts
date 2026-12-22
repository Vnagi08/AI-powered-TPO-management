import type { NextFunction, Request, Response } from "express";
import type { UserRole } from "@tpo/shared";
import { env } from "../config/env.js";
import { verifyAccessToken } from "../utils/jwt.js";
import { AppError } from "./errorHandler.js";

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header?.startsWith("Bearer ")) {
    next(new AppError(401, "Missing or invalid Authorization header"));
    return;
  }

  const token = header.slice("Bearer ".length);
  try {
    const payload = verifyAccessToken(token);
    const isDemo = payload.demo === true;
    if (isDemo && !env.DEMO_MODE) {
      next(new AppError(401, "Demo mode is no longer available"));
      return;
    }
    req.user = { id: payload.sub, role: payload.role, isDemo };
    next();
  } catch {
    next(new AppError(401, "Invalid or expired access token"));
  }
}

export function requireRole(...roles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, "Authentication required"));
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(new AppError(403, "You do not have permission to perform this action"));
      return;
    }
    next();
  };
}
