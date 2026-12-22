import type { Request, Response } from "express";
import { paginationSchema, type ApplyToJobInput, type UpdateApplicationStatusInput } from "@tpo/shared";
import { parseQuery } from "../../middleware/validate.js";
import { getRecruiterCompanyId } from "../recruiters/recruiters.service.js";
import { getParam } from "../../utils/params.js";
import * as applicationsService from "./applications.service.js";

/** null return means "no restriction" (tpo_admin); otherwise the recruiter's own companyId. */
async function resolveCompanyScope(req: Request): Promise<string | null> {
  if (req.user!.role === "tpo_admin") return null;
  return getRecruiterCompanyId(req.user!.id);
}

export async function applyToJobHandler(req: Request, res: Response): Promise<void> {
  const { resumeId } = req.body as ApplyToJobInput;
  const application = await applicationsService.applyToJob(
    getParam(req, "id"),
    req.user!.id,
    resumeId,
    req.user!.isDemo,
  );
  res.status(201).json({ application });
}

export async function listMyApplicationsHandler(req: Request, res: Response): Promise<void> {
  const applications = await applicationsService.listMyApplications(req.user!.id);
  res.json({ applications });
}

export async function listApplicantsForJobHandler(req: Request, res: Response): Promise<void> {
  const companyId = await resolveCompanyScope(req);
  const result = await applicationsService.listApplicantsForJob(
    getParam(req, "id"),
    companyId,
    req.user!.isDemo,
    parseQuery(paginationSchema, req),
  );
  res.json(result);
}

export async function screenJobHandler(req: Request, res: Response): Promise<void> {
  const companyId = await resolveCompanyScope(req);
  const result = await applicationsService.triggerScreeningForJob(
    getParam(req, "id"),
    companyId,
    req.user!.isDemo,
  );
  res.status(202).json(result);
}

export async function rescoreApplicationHandler(req: Request, res: Response): Promise<void> {
  const companyId = await resolveCompanyScope(req);
  const application = await applicationsService.rescoreApplication(getParam(req, "id"), companyId, req.user!.isDemo);
  res.status(202).json({ application });
}

export async function getAiResultHandler(req: Request, res: Response): Promise<void> {
  const role = req.user!.role as "student" | "recruiter" | "tpo_admin";
  const companyId = role === "recruiter" ? await getRecruiterCompanyId(req.user!.id) : null;
  const result = await applicationsService.getAiResult(getParam(req, "id"), {
    userId: req.user!.id,
    role,
    companyId,
    isDemo: req.user!.isDemo,
  });
  res.json({ result });
}

export async function updateApplicationStatusHandler(req: Request, res: Response): Promise<void> {
  const { status, note } = req.body as UpdateApplicationStatusInput;
  const role = req.user!.role as "student" | "recruiter" | "tpo_admin";
  const companyId = role === "recruiter" ? await getRecruiterCompanyId(req.user!.id) : null;

  const application = await applicationsService.updateApplicationStatus(
    getParam(req, "id"),
    { userId: req.user!.id, role, companyId, isDemo: req.user!.isDemo },
    status,
    note,
  );
  res.json({ application });
}
