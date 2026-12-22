import type { Page } from "../features/jobs/jobsApi";
import { Button } from "./ui/Button";

/** Prev/Next controls. Renders nothing when everything fits on one page. */
export function Pagination({ data, onChange }: { data?: Page<unknown>; onChange: (page: number) => void }) {
  if (!data) return null;
  const pages = Math.max(1, Math.ceil(data.total / data.limit));
  if (pages === 1 && data.page === 1) return null;

  return (
    <nav aria-label="Pagination" className="flex items-center justify-center gap-3">
      {/* min() leads back to a real page if the list got shorter in the meantime. */}
      <Button
        size="sm"
        variant="secondary"
        disabled={data.page <= 1}
        onClick={() => onChange(Math.min(data.page - 1, pages))}
      >
        Prev
      </Button>
      <span className="text-sm text-slate-600">
        Page {data.page} of {pages}
      </span>
      <Button size="sm" variant="secondary" disabled={data.page >= pages} onClick={() => onChange(data.page + 1)}>
        Next
      </Button>
    </nav>
  );
}
