import type { ResumeData, ResumeScore, ScreenApplicationJobData } from "@tpo/shared";
import { AiScreeningResult, Application, Job, Resume } from "@tpo/db";
import { SCORING_PROMPT_VERSION } from "../../ai/prompts/scoring-rubric.v2.js";
import { env } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { scoreResumeAgainstJob } from "../../pipeline/scoring/scoreResumeAgainstJob.js";

/**
 * Stands in for the real Gemini call when DRY_RUN=true — computes a real (if
 * naive) score from skill-list overlap so the ranked-applicant UI has something
 * meaningful to sort/show without a Gemini API key. See ARCHITECTURE.md §14.
 */
function buildFixtureScore(requiredSkills: string[], candidateSkills: string[]): ResumeScore {
  const normalize = (s: string) => s.trim().toLowerCase();
  const required = new Set(requiredSkills.map(normalize));
  const candidate = new Set(candidateSkills.map(normalize));
  const matched = [...required].filter((s) => candidate.has(s));
  const missing = [...required].filter((s) => !candidate.has(s));

  const matchScore = required.size === 0 ? 50 : Math.round((matched.length / required.size) * 100);
  const recommendation: ResumeScore["recommendation"] =
    matchScore >= 80 ? "strong_fit" : matchScore >= 40 ? "possible_fit" : "not_a_fit";

  return {
    matchScore,
    matchedSkills: matched,
    missingSkills: missing,
    reasoning: `DRY_RUN fixture — matched ${matched.length}/${required.size || "0"} required skills by exact-text overlap (no real model call).`,
    recommendation,
  };
}

export async function processScreenApplication(data: ScreenApplicationJobData, model: string): Promise<void> {
  const [application, job, resume] = await Promise.all([
    Application.findById(data.applicationId),
    Job.findById(data.jobId),
    Resume.findById(data.resumeId),
  ]);

  if (!application || !job || !resume) {
    logger.warn({ data }, "Missing application/job/resume, skipping screening job");
    return;
  }

  // "pending" is set when a rescore is requested and cleared once it's saved, so a job that
  // runs twice doesn't score twice.
  const previousResultId = application.get("aiScreeningResultId");
  const isRescore = data.rescore === true && application.get("screeningStatus") === "pending";
  if (previousResultId && !isRescore) {
    logger.info({ applicationId: data.applicationId }, "Already screened, skipping");
    return;
  }

  // Throw so BullMQ retries: the resume may still be parsing, or waiting on its own retries.
  if (!resume.get("parsedAt")) {
    throw new Error("Resume has not been parsed yet");
  }

  const resumeData = resume.parsedData as ResumeData;
  const score = env.DRY_RUN
    ? buildFixtureScore(job.get("requiredSkills"), resumeData.skills)
    : await scoreResumeAgainstJob(job.get("jdText"), resumeData, model);

  if (!score) {
    throw new Error("AI scoring returned no parsed output");
  }

  const fields = {
    applicationId: application._id,
    jobId: job._id,
    resumeId: resume._id,
    ...score,
    modelUsed: env.DRY_RUN ? "dry-run-fixture" : model,
    promptVersion: SCORING_PROMPT_VERSION,
    ...(application.get("isDemo") && { isDemo: true }),
  };
  // A rescore overwrites the old result in one write, so there is never a second one.
  const replaced = previousResultId
    ? await AiScreeningResult.findByIdAndUpdate(previousResultId, { $set: fields }, { runValidators: true })
    : null;
  const result = replaced ?? (await AiScreeningResult.create(fields));

  application.set("aiScreeningResultId", result._id);
  application.set("screeningStatus", "done");
  application.set("screeningError", undefined);
  if (application.get("status") === "applied") {
    application.set("status", "screening");
  }
  await application.save();

  logger.info({ applicationId: data.applicationId, matchScore: score.matchScore }, "Screening complete");
}
