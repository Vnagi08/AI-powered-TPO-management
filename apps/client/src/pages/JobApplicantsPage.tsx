import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { useState } from "react";
import {
  listApplicantsForJob,
  rescoreApplicant,
  screenJobApplicants,
  updateApplicationStatus,
  type AiScreeningResult,
  type ApplicationRecord,
} from "../features/jobs/jobsApi";
import { extractErrorMessage } from "../lib/errors";
import { Pagination } from "../components/Pagination";
import { Card } from "../components/ui/Card";
import { Button } from "../components/ui/Button";
import { Badge, type BadgeTone } from "../components/ui/Badge";

const FORWARD_OPTIONS: Record<string, string[]> = {
  applied: ["screening", "rejected"],
  screening: ["shortlisted", "rejected"],
  shortlisted: ["interview", "rejected"],
  interview: ["offered", "rejected"],
  offered: [],
  rejected: [],
  withdrawn: [],
};

const RECOMMENDATION_TONES: Record<string, BadgeTone> = {
  strong_fit: "success",
  possible_fit: "warning",
  not_a_fit: "danger",
};

// A job is retried for about 15 minutes. If one is still pending long after that, it was
// lost, so let the recruiter start another.
const RESCORE_STUCK_MS = 30 * 60 * 1000;

function isRescoring(app: ApplicationRecord): boolean {
  return app.screeningStatus === "pending" && Date.now() - Date.parse(app.updatedAt) < RESCORE_STUCK_MS;
}

export default function JobApplicantsPage() {
  const { id } = useParams<{ id: string }>();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const [isScreening, setIsScreening] = useState(false);
  const [page, setPage] = useState(1);
  const applicantsQuery = useQuery({
    queryKey: ["applicants", id, page],
    queryFn: () => listApplicantsForJob(id!, page),
    enabled: !!id,
    placeholderData: keepPreviousData,
    // Poll while a screening batch we just triggered is still running.
    // A pending result usually takes seconds, but retries can take 15+ minutes: check
    // quickly for the first minute, then slowly.
    refetchInterval: (query) => {
      if (isScreening) return 2000;
      const pending = query.state.data?.items.filter((a) => a.screeningStatus === "pending") ?? [];
      if (pending.length === 0) return false;
      return pending.some((a) => Date.now() - Date.parse(a.updatedAt) < 60_000) ? 3000 : 15_000;
    },
  });

  async function handleTransition(applicationId: string, status: string) {
    setError(null);
    try {
      await updateApplicationStatus(applicationId, status);
      await queryClient.invalidateQueries({ queryKey: ["applicants", id] });
    } catch (err) {
      setError(extractErrorMessage(err));
    }
  }

  async function handleRescore(applicationId: string) {
    setError(null);
    try {
      await rescoreApplicant(applicationId);
    } catch (err) {
      setError(extractErrorMessage(err));
    }
    await queryClient.invalidateQueries({ queryKey: ["applicants", id] });
  }

  async function handleScreen() {
    setError(null);
    setIsScreening(true);
    try {
      const { enqueued } = await screenJobApplicants(id!);
      if (enqueued === 0) {
        setError("Nothing to screen — every applicant already has a result.");
        setIsScreening(false);
        return;
      }
      // Stop polling after a generous window regardless — DRY_RUN fixtures finish in
      // well under a second, but this also covers a real Gemini call.
      setTimeout(() => setIsScreening(false), 15000);
    } catch (err) {
      setError(extractErrorMessage(err));
      setIsScreening(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold text-slate-900">Applicants</h1>
        <Button onClick={handleScreen} disabled={isScreening}>
          {isScreening ? "Screening…" : "Screen unscored applicants with AI"}
        </Button>
      </div>

      {error && <p className="text-sm text-red-600">{error}</p>}

      <Card padded={false} className="divide-y divide-slate-100">
        {applicantsQuery.data?.items.map((app) => {
          const result: AiScreeningResult | undefined =
            typeof app.aiScreeningResultId === "object" ? app.aiScreeningResultId : undefined;
          return (
            <div key={app.id} className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-slate-900">
                    {typeof app.studentId === "string" ? `Applicant ${app.studentId}` : app.studentId?.fullName}
                  </p>
                  <p className="text-xs text-slate-400">
                    {typeof app.studentId === "object" &&
                      app.studentId &&
                      `${app.studentId.department} · Batch ${app.studentId.batchYear} · `}
                    status: {app.status} · applied {new Date(app.createdAt).toLocaleDateString()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {result && (
                    <Badge tone={RECOMMENDATION_TONES[result.recommendation]}>
                      {result.matchScore} · {result.recommendation.replaceAll("_", " ")}
                    </Badge>
                  )}
                  {result && (
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={isRescoring(app)}
                      onClick={() => handleRescore(app.id)}
                    >
                      {isRescoring(app) ? "Rescoring…" : "Rescore"}
                    </Button>
                  )}
                  {!result && app.screeningStatus === "pending" && <Badge tone="warning">Screening…</Badge>}
                  {!result && app.screeningStatus === "failed" && <Badge tone="danger">Screening failed</Badge>}
                  {(FORWARD_OPTIONS[app.status] ?? []).map((next) => (
                    <Button key={next} size="sm" variant="secondary" onClick={() => handleTransition(app.id, next)}>
                      → {next}
                    </Button>
                  ))}
                </div>
              </div>
              {!result && app.screeningStatus === "failed" && (
                <p className="mt-2 text-xs text-red-600">
                  {app.screeningError} Use “Screen unscored applicants with AI” to retry.
                </p>
              )}
              {result && app.screeningStatus === "failed" && (
                <p className="mt-2 text-xs text-red-600">
                  {app.screeningError} The previous score is still shown.
                </p>
              )}
              {result && (
                <p className="mt-2 text-xs text-slate-600">
                  {result.reasoning}
                  {result.matchedSkills.length > 0 && <> · matched: {result.matchedSkills.join(", ")}</>}
                  {result.missingSkills.length > 0 && <> · missing: {result.missingSkills.join(", ")}</>}
                </p>
              )}
            </div>
          );
        })}
        {applicantsQuery.data?.total === 0 && (
          <p className="p-4 text-sm text-slate-600">No applicants yet.</p>
        )}
      </Card>

      <Pagination data={applicantsQuery.data} onChange={setPage} />
    </div>
  );
}
