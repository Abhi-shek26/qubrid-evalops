"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { apiFetch, clearToken, getApiErrorMessage } from "../../lib-api";
import { useRequireAuth } from "../../lib/useRequireAuth";

interface Project {
  id: string;
  name: string;
  model: string;
  description?: string;
}

export default function Dashboard() {
  const router = useRouter();
  const { user, loading: authLoading } = useRequireAuth();
  const [projects, setProjects] = useState<Project[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    if (authLoading || !user) return;
    setLoading(true);
    apiFetch<Project[]>("/api/v1/projects", { auth: true })
      .then((data) => setProjects(Array.isArray(data) ? data : []))
      .catch((err) => setError(getApiErrorMessage(err, "Failed to load projects.")))
      .finally(() => setLoading(false));
  }, [authLoading, user]);

  function logout() {
    clearToken();
    router.push("/login");
  }

  if (authLoading) {
    return (
      <main>
        <div className="card"><p>Checking your session…</p></div>
      </main>
    );
  }

  return (
    <main>
      <div className="card">
        <h1>Dashboard</h1>
        <p>{user ? `Welcome back, ${user.name}. ` : ""}Projects and evaluation suites.</p>
        <div className="hero-actions">
          <Link href="/projects/new" className="btn">New Project</Link>
          <button className="btn btn-secondary" onClick={logout}>Logout</button>
        </div>
      </div>

      {loading && <div className="card"><p>Loading projects…</p></div>}
      {!loading && error && (
        <div className="card">
          <div className="alert alert-error">{error}</div>
          <button className="btn btn-secondary" onClick={() => window.location.reload()}>Retry</button>
        </div>
      )}
      {!loading && !error && projects.length === 0 && (
        <div className="card">
          <h2 className="section-title">No projects yet</h2>
          <p className="section-sub">Create your first project to start evaluating.</p>
          <Link href="/projects/new" className="btn">Create project</Link>
        </div>
      )}
      {!loading &&
        !error &&
        projects.map((x) => (
          <Link key={x.id} href={`/projects/${x.id}`}>
            <div className="card">
              <h2>{x.name}</h2>
              <small>{x.model}</small>
              <p>{x.description}</p>
            </div>
          </Link>
        ))}
    </main>
  );
}
