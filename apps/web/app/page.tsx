import Link from "next/link";

const FEATURES = [
  {
    title: "Versioned datasets",
    text: "Snapshot test cases into immutable versions so every experiment stays reproducible.",
  },
  {
    title: "Multi-evaluator scoring",
    text: "Rule checks, LLM-as-a-Judge, and RAG evaluators for correctness, groundedness, citations and hallucinations.",
  },
  {
    title: "Baseline regression gates",
    text: "Compare each run against an accepted baseline and block quality drops before they ship.",
  },
  {
    title: "CI-ready quality checks",
    text: "Run fresh, uncached evaluations from GitHub Actions and pass or fail the PR automatically.",
  },
  {
    title: "Analytics & trends",
    text: "Track quality, pass rate, latency, tokens, cost and evaluator performance over time.",
  },
  {
    title: "LLM response caching",
    text: "Redis-backed caching with hit/miss metrics and estimated savings on repeat runs.",
  },
];

export default function Home() {
  return (
    <main>
      <section className="hero">
        <div className="pill-row">
          <span className="pill">Evaluation</span>
          <span className="pill">Regression testing</span>
          <span className="pill">CI quality gates</span>
          <span className="pill">LLM analytics</span>
        </div>
        <h1>Regression testing for AI applications</h1>
        <p className="lead">
          Qubrid EvalOps runs versioned evaluation datasets against your Qubrid-powered app,
          scores responses with multiple evaluators, compares runs to baselines, and blocks
          regressions in CI.
        </p>
        <div className="hero-actions">
          <Link href="/demo" className="btn">Explore guest demo →</Link>
          <Link href="/register" className="btn btn-secondary">Get started</Link>
          <Link href="/login" className="btn btn-secondary">Login</Link>
        </div>
      </section>

      <section className="card">
        <h2 className="section-title">How it works</h2>
        <p className="section-sub">From dataset to CI decision in one repeatable loop.</p>
        <ol className="steps">
          <li>Create a project and a versioned dataset of test cases.</li>
          <li>Configure evaluators: rules, LLM judge, and RAG checks.</li>
          <li>Run an experiment and watch queued → running → completed.</li>
          <li>Set a good run as the baseline, then compare future runs.</li>
          <li>Enforce the quality gate from GitHub Actions on every PR.</li>
        </ol>
      </section>

      <section>
        <h2 className="section-title">Everything you need to ship AI safely</h2>
        <p className="section-sub">Deterministic checks where possible, semantic checks where needed.</p>
        <div className="feature-grid">
          {FEATURES.map((f) => (
            <div key={f.title} className="card feature">
              <h3>{f.title}</h3>
              <p>{f.text}</p>
            </div>
          ))}
        </div>
      </section>

      <section className="card">
        <h2 className="section-title">Start evaluating in minutes</h2>
        <p className="section-sub">Create an account, add a project, and run your first experiment.</p>
        <div className="hero-actions">
          <Link href="/register" className="btn">Create account</Link>
          <Link href="/dashboard" className="btn btn-secondary">Open dashboard</Link>
        </div>
      </section>

      <footer className="footer">
        <span>Qubrid EvalOps — repeatable, versioned, observable AI evaluation.</span>
        <span>Frontend · API · Worker · CI action</span>
      </footer>
    </main>
  );
}
