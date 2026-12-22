import type { Request, Response } from "express";
import type { RecruiterProfileInput } from "@tpo/shared";
import { assertSelfOrAdmin } from "../../middleware/access.js";
import { getParam } from "../../utils/params.js";
import * as recruitersService from "./recruiters.service.js";

const assertAccess = (req: Request) => assertSelfOrAdmin(req, "You can only access your own recruiter profile");

export async function getProfileHandler(req: Request, res: Response): Promise<void> {
  await assertAccess(req);
  const profile = await recruitersService.getRecruiterProfile(getParam(req, "id"));
  res.json({ profile });
}

export async function upsertProfileHandler(req: Request, res: Response): Promise<void> {
  await assertAccess(req);
  const profile = await recruitersService.upsertRecruiterProfile(
    getParam(req, "id"),
    req.body as RecruiterProfileInput,
  );
  res.json({ profile });
}
