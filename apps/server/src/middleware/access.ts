import type { Request } from "express";
import { mongoose, User } from "@tpo/db";
import { assertDemoScope } from "../utils/demo.js";
import { getParam } from "../utils/params.js";
import { AppError } from "./errorHandler.js";

/** For /:id routes where id is a user id: allows that user, or an admin on the same side of the demo split. */
export async function assertSelfOrAdmin(req: Request, message: string): Promise<void> {
  const targetId = getParam(req, "id");
  if (req.user!.id === targetId) return;
  if (req.user!.role !== "tpo_admin") {
    throw new AppError(403, message);
  }
  const target = mongoose.isValidObjectId(targetId) ? await User.findById(targetId) : null;
  if (!target) {
    throw new AppError(404, "User not found");
  }
  assertDemoScope(target, req.user!.isDemo, "User not found");
}
