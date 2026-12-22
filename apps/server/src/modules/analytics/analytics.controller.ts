import type { Request, Response } from "express";
import { assertSelfOrAdmin } from "../../middleware/access.js";
import { getParam } from "../../utils/params.js";
import * as analyticsService from "./analytics.service.js";

export async function getPlacementsHandler(req: Request, res: Response): Promise<void> {
  res.json(await analyticsService.getPlacementStats(req.user!.isDemo));
}

export async function getRecruiterFunnelHandler(req: Request, res: Response): Promise<void> {
  await assertSelfOrAdmin(req, "You can only view your own recruiter funnel");
  const funnel = await analyticsService.getRecruiterFunnel(getParam(req, "id"));
  res.json({ funnel });
}

export async function getDepartmentStatsHandler(req: Request, res: Response): Promise<void> {
  const stats = await analyticsService.getDepartmentStats(getParam(req, "dept"), req.user!.isDemo);
  res.json(stats);
}
