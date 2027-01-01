# EvalOps documentation

[Project home](../README.md) · [Guest demo](https://qubrid-evalops-web.vercel.app/demo) · [Dashboard](https://qubrid-evalops-web.vercel.app/)

## Follow a complete evaluation

1. [Start the stack](LOCAL-REVIEW.md) or sign in to a hosted instance.
2. [Build a two-case test](../Sample-Test-Project.md). Approve a baseline, introduce one wrong answer and recover.
3. [Read scores and compare runs](EVALUATION.md). Try the [six-case model lab](MODEL-LAB.md) for prompts, model judges and retrieval checks.
4. [Connect your application](APPLICATIONS.md). Supply JSON or test a live endpoint.
5. [Run the gate in GitHub Actions](GITHUB-CI.md). Choose a model check or a client-code check.
6. [Display repository status](GITHUB-REVIEW.md). Understand cancellations and failures that occur before a score exists.

## Maintain an installation

| Guide | Questions it answers |
| --- | --- |
| [Architecture and source map](ARCHITECTURE.md) | What gets frozen? Which process owns each step? Where are results stored? |
| [API contracts](API.md) | How do I submit a run, poll it and interpret the response? |
| [Operations](OPERATIONS.md) | Which environment variables and service checks matter? How do I diagnose failures? |
| [SQL Server](SQL-SERVER.md) | Which database am I using? How do I avoid replaying overlapping migrations? |
| [Local setup and tests](LOCAL-REVIEW.md) | Which ports, commands and test dependencies do I need? |

## Who needs a credential?

| Actor | Credential or access | Where it belongs |
| --- | --- | --- |
| Guest | None | The browser runs the fixtures |
| Project owner | Account session | Dashboard and owner API requests |
| GitHub scoring job | Project CI token | Protected GitHub Actions secret |
| API operator | Database, Redis and JWT signing settings | API runtime |
| Worker operator | Database, Redis and provider credentials when inference is enabled | Worker runtime |
| GitHub App operator | App ID, private key and project mapping | API runtime only |

The CI token lets the Action submit and read project evaluations. The GitHub App lets the API read workflow status. Either integration can be configured independently. Never put either credential in a frontend environment variable.
