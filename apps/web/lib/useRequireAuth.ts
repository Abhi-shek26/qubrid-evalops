"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch, getToken } from "../lib-api";

export interface SessionUser {
  id: string;
  name: string;
  email: string;
}

/**
 * Guard for protected pages. Redirects to /login when there is
 * no token or the token is rejected by the API.
 */
export function useRequireAuth() {
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!getToken()) {
      router.replace("/login");
      return;
    }
    apiFetch<SessionUser>("/api/v1/auth/me", { auth: true })
      .then(setUser)
      .catch(() => router.replace("/login?expired=1"))
      .finally(() => setLoading(false));
  }, [router]);

  return { user, loading };
}
