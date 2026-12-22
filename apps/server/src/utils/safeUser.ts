import type { UserRole } from "@tpo/shared";

export interface SafeUser {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  isEmailVerified: boolean;
  status: string;
  isDemo: boolean;
}

// Never leak passwordHash / tokens to the client — this is the one shape auth
// responses are allowed to return.
export function toSafeUser(user: Omit<SafeUser, "id" | "isDemo"> & { isDemo?: boolean | null; _id: { toString(): string } }): SafeUser {
  return {
    id: user._id.toString(),
    email: user.email,
    fullName: user.fullName,
    role: user.role,
    isEmailVerified: user.isEmailVerified,
    status: user.status,
    isDemo: user.isDemo === true,
  };
}
