import { Job } from "@tpo/db";
import type { CreateJobInput, UpdateJobInput } from "@tpo/shared";
import { AppError } from "../../middleware/errorHandler.js";
import { assertDemoScope, demoFilter } from "../../utils/demo.js";

export interface JobListFilters {
  status?: string;
  department?: string;
  companyId?: string;
}

export async function createJob(companyId: string, postedBy: string, input: CreateJobInput, isDemo: boolean) {
  return Job.create({ ...input, companyId, postedBy, status: "draft", ...(isDemo && { isDemo }) });
}

export async function listJobs(filters: JobListFilters, isDemo: boolean) {
  const query: Record<string, unknown> = demoFilter(isDemo);
  if (filters.status) query.status = filters.status;
  if (filters.companyId) query.companyId = filters.companyId;
  if (filters.department) query.eligibleDepartments = filters.department;
  return Job.find(query).sort({ createdAt: -1 });
}

export async function getJobById(id: string, isDemo: boolean) {
  const job = await Job.findById(id);
  if (!job) {
    throw new AppError(404, "Job not found");
  }
  assertDemoScope(job, isDemo, "Job not found");
  return job;
}

// `companyId` is null for a tpo_admin, who may manage any job regardless of company.
async function getOwnedJobOr403(id: string, companyId: string | null, isDemo: boolean) {
  const job = await getJobById(id, isDemo);
  if (companyId !== null && job.get("companyId").toString() !== companyId) {
    throw new AppError(403, "You can only manage jobs posted by your own company");
  }
  return job;
}

export async function updateJob(
  id: string,
  companyId: string | null,
  input: UpdateJobInput,
  isDemo: boolean,
) {
  const job = await getOwnedJobOr403(id, companyId, isDemo);
  job.set(input);
  await job.save();
  return job;
}

export async function publishJob(id: string, companyId: string | null, isDemo: boolean) {
  const job = await getOwnedJobOr403(id, companyId, isDemo);
  if (job.get("status") !== "draft") {
    throw new AppError(400, `Cannot publish a job with status "${job.get("status")}"`);
  }
  job.set("status", "open");
  await job.save();
  return job;
}
