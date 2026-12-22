import { apiClient } from "../../lib/apiClient";

export interface JobRecord {
  id: string;
  title: string;
  description: string;
  jdText: string;
  requiredSkills: string[];
  eligibleDepartments: string[];
  eligibleBatchYears: number[];
  status: "draft" | "open" | "closed";
  applicationDeadline: string;
  companyId: string;
}

export interface Page<T> {
  items: T[];
  page: number;
  limit: number;
  total: number;
}

export async function listOpenJobs(page: number): Promise<Page<JobRecord>> {
  const { data } = await apiClient.get("/jobs", { params: { page } });
  return data;
}

export async function listMyCompanyJobs(page: number): Promise<Page<JobRecord>> {
  const { data } = await apiClient.get("/jobs", { params: { mine: "true", page } });
  return data;
}

export async function getJob(id: string): Promise<JobRecord> {
  const { data } = await apiClient.get(`/jobs/${id}`);
  return data.job;
}

export interface CreateJobPayload {
  title: string;
  description: string;
  jdText: string;
  requiredSkills: string[];
  eligibleDepartments: string[];
  eligibleBatchYears: number[];
  applicationDeadline: string;
}

export async function createJob(input: CreateJobPayload): Promise<JobRecord> {
  const { data } = await apiClient.post("/jobs", input);
  return data.job;
}

export async function publishJob(id: string): Promise<JobRecord> {
  const { data } = await apiClient.post(`/jobs/${id}/publish`);
  return data.job;
}

export async function applyToJob(jobId: string, resumeId: string): Promise<void> {
  await apiClient.post(`/jobs/${jobId}/applications`, { resumeId });
}

export interface AiScreeningResult {
  id: string;
  matchScore: number;
  matchedSkills: string[];
  missingSkills: string[];
  reasoning: string;
  recommendation: "strong_fit" | "possible_fit" | "not_a_fit";
  modelUsed: string;
}

export interface ApplicationRecord {
  id: string;
  // Populated to { id, title } on /applications/me; a plain id string elsewhere
  // (e.g. the recruiter's applicant list, which doesn't need the job's own title).
  jobId: string | { id: string; title: string };
  // Populated on the recruiter's applicant list; a plain id string elsewhere.
  studentId: string | { id: string; fullName: string; department: string; batchYear: number };
  resumeId: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  // Populated on the recruiter's applicant list (listApplicantsForJob) once screened.
  aiScreeningResultId?: AiScreeningResult | string;
  screeningStatus?: "pending" | "done" | "failed";
  screeningError?: string;
}

export async function listMyApplications(): Promise<ApplicationRecord[]> {
  const { data } = await apiClient.get("/applications/me");
  return data.applications;
}

export async function listApplicantsForJob(jobId: string, page: number): Promise<Page<ApplicationRecord>> {
  const { data } = await apiClient.get(`/jobs/${jobId}/applications`, { params: { page } });
  return data;
}

export async function updateApplicationStatus(
  applicationId: string,
  status: string,
  note?: string,
): Promise<ApplicationRecord> {
  const { data } = await apiClient.patch(`/applications/${applicationId}/status`, { status, note });
  return data.application;
}

export async function rescoreApplicant(applicationId: string): Promise<void> {
  await apiClient.post(`/applications/${applicationId}/rescore`);
}

export async function screenJobApplicants(jobId: string): Promise<{ enqueued: number }> {
  const { data } = await apiClient.post(`/jobs/${jobId}/screen`);
  return data;
}
