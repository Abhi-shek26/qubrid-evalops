"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { ApiError, apiFetch, getApiErrorMessage, setToken } from "../../lib-api";

interface LoginResponse {
  token: string;
  user: { id: string; name: string; email: string };
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const expired = searchParams.get("expired") === "1";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string[]>>({});
  const [formError, setFormError] = useState("");
  const [loading, setLoading] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    const local: Record<string, string[]> = {};
    if (!isValidEmail(email)) local.email = ["Enter a valid email address"];
    if (!password) local.password = ["Password is required"];
    setFieldErrors(local);
    if (Object.keys(local).length > 0) return;

    setLoading(true);
    try {
      const data = await apiFetch<LoginResponse>("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({ email: email.trim(), password }),
      });
      setToken(data.token);
      router.push("/dashboard");
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length > 0) {
        setFieldErrors(err.fieldErrors);
      }
      setFormError(getApiErrorMessage(err, "Login failed. Please try again."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <div className="card form-wrap">
        <h1 className="form-title">Welcome back</h1>
        <p className="form-sub">Login to continue to your evaluation dashboard.</p>
        {expired && <div className="alert alert-info">Your session expired. Please login again.</div>}
        {formError && <div className="alert alert-error">{formError}</div>}
        <form onSubmit={submit} noValidate>
          <label>
            Email
            <input
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              type="email"
              autoComplete="email"
              placeholder="you@company.com"
              className={fieldErrors.email ? "input-error" : ""}
            />
          </label>
          {fieldErrors.email && <p className="field-error">{fieldErrors.email[0]}</p>}
          <label>
            Password
            <span className="password-row">
              <input
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                type={showPassword ? "text" : "password"}
                autoComplete="current-password"
                placeholder="••••••••"
                className={fieldErrors.password ? "input-error" : ""}
              />
              <button type="button" className="password-toggle" onClick={() => setShowPassword((v) => !v)}>
                {showPassword ? "Hide" : "Show"}
              </button>
            </span>
          </label>
          {fieldErrors.password && <p className="field-error">{fieldErrors.password[0]}</p>}
          <button className="btn btn-block" disabled={loading}>
            {loading ? "Logging in…" : "Login"}
          </button>
        </form>
        <p className="auth-switch">
          <Link href="/demo">Explore as a guest</Link> · No account yet? <Link href="/register">Create one</Link>
        </p>
      </div>
    </main>
  );
}

export default function Login() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
