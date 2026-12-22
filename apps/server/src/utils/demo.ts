import type { UserRole } from "@tpo/shared";
import { AppError } from "../middleware/errorHandler.js";

/** Reserved for seeded accounts: nobody can register with it, and no email is ever sent to it. */
export const DEMO_EMAIL_DOMAIN = "demo.example.com";

/** The seeded account behind each "Try as ..." button. */
export const DEMO_LOGIN_EMAILS: Record<UserRole, string> = {
  student: `student@${DEMO_EMAIL_DOMAIN}`,
  recruiter: `recruiter@${DEMO_EMAIL_DOMAIN}`,
  tpo_admin: `admin@${DEMO_EMAIL_DOMAIN}`,
};

export function isDemoEmail(email: string): boolean {
  return email.trim().toLowerCase().endsWith(`@${DEMO_EMAIL_DOMAIN}`);
}

/**
 * Demo accounts need no password, so anyone can use them. Demo and real data are kept
 * fully apart: demo users only see demo documents, and real users never see them.
 * Every query that isn't limited to the user's own documents must use this filter or
 * assertDemoScope.
 */
export function demoFilter(isDemo: boolean): { isDemo: true } | { isDemo: { $ne: true } } {
  return isDemo ? { isDemo: true } : { isDemo: { $ne: true } };
}

/** Checks a loaded document against the same rule as demoFilter. */
export function assertDemoScope(doc: { get(path: string): unknown }, isDemo: boolean, notFound: string): void {
  const docIsDemo = doc.get("isDemo") === true;
  if (docIsDemo === isDemo) return;
  if (isDemo) {
    throw new AppError(403, "Demo accounts can only access demo data");
  }
  throw new AppError(404, notFound);
}
