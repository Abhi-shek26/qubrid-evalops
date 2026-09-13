"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { API_URL, authHeaders } from "../../../lib-api";

export default function NewProject() {
  const r = useRouter();
  const [n, setN] = useState("");
  const [d, setD] = useState("");
  const [m, setM] = useState("openai/gpt-oss-120b");
  const [sp, setSp] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function s(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (!n.trim()) {
      setError("Project name is required.");
      return;
    }
    setLoading(true);
    try {
      const q = await fetch(`${API_URL}/api/v1/projects`, {
        method: "POST",
        headers: authHeaders(),
        body: JSON.stringify({
          name: n.trim(),
          description: d,
          model: m,
          systemPrompt: sp,
          inputCostPerMillion: 0,
          outputCostPerMillion: 0,
        }),
      });
      const x = await q.json();
      if (!q.ok) {
        setError(x.message || "Failed to create project.");
        return;
      }
      r.push(`/projects/${x.data.id}`);
    } catch {
      setError("Cannot reach the API. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main>
      <Link href="/dashboard" className="back-link">← Back to dashboard</Link>
      <div className="card form-wrap" style={{ maxWidth: 560 }}>
        <h1 className="form-title">New project</h1>
        <p className="form-sub">Projects group datasets, evaluators and experiments.</p>
        {error && <div className="alert alert-error">{error}</div>}
        <form onSubmit={s}>
          <label>Name<input value={n} onChange={(e) => setN(e.target.value)} placeholder="My AI app" /></label>
          <label>Description<textarea value={d} onChange={(e) => setD(e.target.value)} /></label>
          <label>Qubrid model<input value={m} onChange={(e) => setM(e.target.value)} /></label>
          <label>System prompt<textarea value={sp} onChange={(e) => setSp(e.target.value)} placeholder="Optional system prompt used by the AI application" /></label>
          <button className="btn btn-block" disabled={loading}>{loading ? "Creating…" : "Create project"}</button>
        </form>
      </div>
    </main>
  );
}
