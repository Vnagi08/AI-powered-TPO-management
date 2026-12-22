import type { Request, Response } from "express";
import type { CreateCompanyInput, VerifyCompanyInput } from "@tpo/shared";
import { getParam } from "../../utils/params.js";
import * as companiesService from "./companies.service.js";

export async function createCompanyHandler(req: Request, res: Response): Promise<void> {
  const company = await companiesService.createCompany(req.body as CreateCompanyInput);
  res.status(201).json({ company });
}

export async function listCompaniesHandler(req: Request, res: Response): Promise<void> {
  const companies = await companiesService.listCompanies(req.user!.isDemo);
  res.json({ companies });
}

export async function getCompanyHandler(req: Request, res: Response): Promise<void> {
  const company = await companiesService.getCompanyById(getParam(req, "id"), req.user!.isDemo);
  res.json({ company });
}

export async function verifyCompanyHandler(req: Request, res: Response): Promise<void> {
  const { verifiedByAdmin } = req.body as VerifyCompanyInput;
  const company = await companiesService.setCompanyVerified(
    getParam(req, "id"),
    verifiedByAdmin,
    req.user!.isDemo,
  );
  res.json({ company });
}
