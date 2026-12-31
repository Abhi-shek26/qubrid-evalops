"use client";

import Link from "next/link";

export type ProjectTab = "overview" | "datasets" | "evaluators" | "experiments" | "integration" | "compare";

interface Props {
  projectId: string;
  active: ProjectTab;
}

/**
 * Consistent in-project navigation shown at the top of every
 * project route so users can move between sections + back out.
 */
export default function ProjectNav({ projectId, active }: Props) {
  const tabs: Array<{ key: ProjectTab; label: string; href: string }> = [
    { key: "overview", label: "Overview", href: `/projects/${projectId}` },
    { key: "datasets", label: "Datasets", href: `/projects/${projectId}/datasets` },
    { key: "evaluators", label: "Evaluators", href: `/projects/${projectId}/evaluators` },
    { key: "experiments", label: "Experiments", href: `/projects/${projectId}/experiments` },
    { key: "compare", label: "Compare", href: `/projects/${projectId}/compare` },
    { key: "integration", label: "Settings & CI", href: `/projects/${projectId}/integration` },
  ];

  return (
    <div>
      <Link href="/dashboard" className="back-link">← All projects</Link>
      <div className="project-nav">
        {tabs.map((t) => (
          <Link key={t.key} href={t.href} className={`tab${active === t.key ? " active" : ""}`}>
            {t.label}
          </Link>
        ))}
      </div>
    </div>
  );
}
