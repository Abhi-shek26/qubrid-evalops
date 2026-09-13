"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ApiError, apiFetch, getApiErrorMessage, setToken } from "../../lib-api";

interface RegisterResponse {
  token: string;
  user: { id: string; name: string; email: string };
}

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

export default function Register() {
  const router = useRouter();
  const [name, setName] = useState("");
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
    if (!name.trim()) local.name = ["Name is required"];
    if (!isValidEmail(email)) local.email = ["Enter a valid email address"];
    if (password.length < 8) local.password = ["Password must be at least 8 characters"];
    setFieldErrors(local);
    if (Object.keys(local).length > 0) return;

    setLoading(true);
    try {
      const data = await apiFetch<RegisterResponse>("/api/v1/auth/register", {
        method: "POST",
        body: JSON.stringify({ name: name.trim(), email: email.trim(), password }),
      });
      setToken(data.token);
      router.push("/dashboard");
    } catch (err) {
      if (err instanceof ApiError && Object.keys(err.fieldErrors).length > 0) {
        setFieldErrors(err.fieldErrors);
      }
      setFormError(getApiErrorMessage(err, "Registration failed. Please try again."));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <div className="card form-wrap">
        <h1 className="form-title">Create account</h1>
        <p className="form-sub">Start running evaluations and CI regression gates.</p>
        {formError && <div className="alert alert-error">{formError}</div>}
        <form onSubmit={submit} noValidate>
          <label>
            Name
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoComplete="name"
              placeholder="Ada Lovelace"
              className={fieldErrors.name ? "input-error" : ""}
            />
          </label>
          {fieldErrors.name && <p className="field-error">{fieldErrors.name[0]}</p>}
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
                autoComplete="new-password"
                placeholder="8+ characters"
                className={fieldErrors.password ? "input-error" : ""}
              />
              <button type="button" className="password-toggle" onClick={() => setShowPassword((v) => !v)}>
                {showPassword ? "Hide" : "Show"}
              </button>
            </span>
          </label>
          {fieldErrors.password ? (
            <p className="field-error">{fieldErrors.password[0]}</p>
          ) : (
            <p className="hint">Use at least 8 characters.</p>
          )}
          <button className="btn btn-block" disabled={loading}>
            {loading ? "Creating account…" : "Register"}
          </button>
        </form>
        <p className="auth-switch">
          Already have an account? <Link href="/login">Login</Link>
        </p>
      </div>
    </main>
  );
}
